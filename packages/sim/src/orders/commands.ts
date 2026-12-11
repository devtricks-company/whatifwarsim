import { isFixed } from "../supply/levels";
import { isLandingShip, liftCapacityT, roomAboardT, shipCarrying, unitWeightT } from "../naval/amphibious";
import { minefieldsToAvoid, minesAboard } from "../naval/mines";
import { isShip } from "../naval/status";
import { attackRangeM } from "../combat/strength";
import { SIDES, type GeoPoint, type Order, type SideId, type SimContext, type SimEvent, type UnitState, type WorldState } from "../core/types";
import { cloneData, emit } from "../core/world";
import { planRoute } from "../terrain/route";

/** An order as the player (or the AI) gives it; the engine adds the id and plans the route. */
export interface MoveOrderSpec {
  kind: "move";
  to: GeoPoint;
}
/** Close on an enemy unit the side has spotted and fight it (for a flight: a strike, or an intercept of enemy aircraft). */
export interface AttackOrderSpec {
  kind: "attack";
  target: string;
}
/** Aircraft only: hold over a point and engage what comes in reach, coming back after each refuel. */
export interface PatrolOrderSpec {
  kind: "patrol";
  to: GeoPoint;
}
/** Ships carrying mines only: sail to a point and lay all their mines there. */
export interface LayMinesOrderSpec {
  kind: "layMines";
  to: GeoPoint;
}
/** Landing ships with troops aboard only: sail to the water nearest a point, put the troops ashore and send them on to it. */
export interface LandOrderSpec {
  kind: "land";
  to: GeoPoint;
}
/** Land units only: go to a friendly landing ship with room for it and board it. Always its last order. */
export interface EmbarkOrderSpec {
  kind: "embark";
  ship: string;
}
export type OrderSpec = MoveOrderSpec | AttackOrderSpec | PatrolOrderSpec | LayMinesOrderSpec | LandOrderSpec | EmbarkOrderSpec;

/** Orders for one unit. */
export type UnitCommand =
  /** Replace the unit's orders. An empty list means: stop and hold where it is. */
  | { kind: "setOrders"; unit: string; orders: OrderSpec[] }
  /** Queue orders after the ones the unit already has. */
  | { kind: "addOrders"; unit: string; orders: OrderSpec[] };

/**
 * The only way orders enter the world. Commands are applied between ticks and
 * logged as `command` events, so a run can be replayed exactly from its start
 * state and its event log (see `commandsFromEvents`).
 */
export type Command =
  | UnitCommand
  /** Hand a side to the computer (it starts giving orders at the next tick) or take it back. */
  | { kind: "setAi"; side: SideId; enabled: boolean };

/** Why the computer gave an order: logged with it, so the log can explain it. */
export type AiReason = "withdraw" | "breakOff" | "engage" | "resupply" | "reload" | "return" | "patrol";

/** Marks a command as the computer's: `about` is the other unit the reason refers to (a depot, a unit to resupply, a target). */
export interface AiOrigin {
  by: "ai";
  reason: AiReason;
  about?: string;
}

export interface TimedCommand {
  /** Apply before this tick runs. */
  tick: number;
  command: Command;
}

/**
 * Apply a command now, i.e. before the next tick. Routes are planned straight
 * away so they can be shown at once, even while the run is paused.
 * Returns false (and logs `commandRejected` with a reason) when the unit is
 * unknown or aboard a ship, a position is invalid, the order does not suit
 * the unit (move orders are for land units and ships, patrols for aircraft,
 * laying mines for ships with mines aboard, landing for landing ships with
 * troops aboard, embarking for land units, as their last order, on a friendly
 * landing ship with room for them), or an attack cannot be
 * carried out: the target is unknown, on the same side, not spotted by the
 * unit's side, beyond the unit's weapons (or rounds left), an aircraft that a
 * land unit cannot chase, or the unit is broken. Fixed installations take no orders.
 * Flights fly straight lines: their orders are planned without the terrain.
 * Ships' routes keep out of the enemy minefields their side knows of when
 * there is a way round (see `minefieldsToAvoid`).
 *
 * `setAi` hands a side to the computer (which then gives its orders, see
 * src/ai) or takes it back; the player's orders to a computer-played side
 * still apply, until the computer changes them. Orders the computer gives
 * carry an `origin`: it is logged with the command, and `commandsFromEvents`
 * leaves those commands out (a replay makes them again).
 */
export function applyCommand(world: WorldState, ctx: SimContext, command: Command, origin?: AiOrigin): boolean {
  if (command.kind === "setAi") {
    if (!SIDES.includes(command.side)) {
      emit(world, "commandRejected", { command: cloneData(command), reason: `unknown side "${String(command.side)}"` });
      return false;
    }
    emit(world, "command", { command: cloneData(command) });
    if (!command.enabled) world.ai[command.side] = null;
    else if (!world.ai[command.side]) world.ai[command.side] = { posts: {}, nextThink: world.tick };
    return true;
  }
  const unit = world.units.find((u) => u.id === command.unit);
  const problem = !unit ? unknownUnit(world, command.unit) : (orderAfterEmbark(unit, command) ?? orderProblem(world, ctx, unit, command.orders));
  if (problem || !unit) {
    emit(world, "commandRejected", { command: cloneData(command), reason: problem ?? "unknown unit", ...origin });
    return false;
  }
  emit(world, "command", { command: cloneData(command), ...origin });
  if (command.kind === "setOrders") unit.orders = [];
  for (const spec of command.orders) unit.orders.push(planOrder(world, ctx, unit, spec));
  return true;
}

function unknownUnit(world: WorldState, id: string): string {
  const ship = shipCarrying(world, id);
  if (!ship) return `unknown unit "${id}"`;
  const unit = ship.embarked.find((u) => u.id === id)!;
  return `${unit.name} is aboard ${ship.name}: order the ship to land it first`;
}

/** Orders added after an embark order could never be carried out. */
function orderAfterEmbark(unit: UnitState, command: UnitCommand): string | null {
  if (command.kind !== "addOrders" || command.orders.length === 0) return null;
  return unit.orders[unit.orders.length - 1]?.kind === "embark" ? `${unit.name} is to embark: no orders can follow that` : null;
}

/**
 * The order the engine makes of a spec (with its id, and its route planned
 * from where the unit's current orders end); the spec must have passed
 * `orderProblem`. The engine's own orders (troops sent on from the beach)
 * are made with it too.
 */
export function planOrder(world: WorldState, ctx: SimContext, unit: UnitState, spec: OrderSpec): Order {
  const id = `o${world.nextOrderId++}`;
  const route = (to: GeoPoint) =>
    unit.flight ? { path: [plannedEnd(unit), copy(to)], blocked: false } : planRoute(ctx, unit, plannedEnd(unit), to, minefieldsToAvoid(world, unit));
  if (spec.kind === "move" || spec.kind === "patrol" || spec.kind === "layMines" || spec.kind === "land") {
    const to = copy(spec.to);
    const plan = route(to);
    if (spec.kind === "patrol") return { kind: "patrol", id, to, path: plan.path, blocked: false, next: 0, onStation: false };
    if (spec.kind === "layMines") return { kind: "layMines", id, to, path: plan.path, blocked: plan.blocked, next: 0, field: null, carry: 0 };
    if (spec.kind === "land") return { kind: "land", id, to, path: plan.path, blocked: plan.blocked, next: 0, beach: null, carry: 0, landed: 0 };
    return { kind: "move", id, to, path: plan.path, blocked: plan.blocked, next: 0 };
  }
  if (spec.kind === "embark") {
    const ship = world.units.find((u) => u.id === spec.ship)!;
    const to = plannedEnd(ship);
    const plan = route(to);
    return { kind: "embark", id, ship: ship.id, to, path: plan.path, blocked: plan.blocked, next: 0, carry: 0 };
  }
  const to = copy(world.contacts[unit.side].find((c) => c.unit === spec.target)!.position);
  const plan = route(to);
  return { kind: "attack", id, target: spec.target, to, path: plan.path, blocked: plan.blocked, next: 0, engaged: false };
}

/** Why the orders cannot be given to the unit, or null if they can. */
export function orderProblem(world: WorldState, ctx: SimContext, unit: UnitState, specs: readonly OrderSpec[]): string | null {
  if (specs.length > 0 && isFixed(unit)) return `${unit.name} is a fixed installation and cannot move or attack`;
  for (const [i, spec] of specs.entries()) {
    if (spec?.kind === "land") {
      if (!isShip(unit) || liftCapacityT(unit) <= 0) return `only landing ships land troops`;
      if (unit.broken) return `${unit.name} is no longer combat effective`;
      if (unit.embarked.length === 0) return `${unit.name} has no troops aboard`;
      if (!isValidPoint(spec.to)) return "an order has an invalid position";
      continue;
    }
    if (spec?.kind === "embark") {
      if (unit.flight || isShip(unit) || isFixed(unit)) return `only land units embark`;
      const ship = world.units.find((u) => u.id === spec.ship);
      if (!ship) return `unknown ship "${spec.ship}"`;
      if (ship.side !== unit.side) return `${unit.name} can only embark on its own side's ships`;
      if (!isLandingShip(ship)) return `${ship.name} cannot carry troops`;
      if (i !== specs.length - 1) return `embarking has to be ${unit.name}'s last order`;
      const weight = unitWeightT(unit);
      if (weight === null) return `${unit.name}'s weight is not known, so no ship can lift it`;
      const room = roomAboardT(ship);
      if (weight > room) return `${unit.name} (${Math.round(weight)} t) does not fit: ${ship.name} has room for ${Math.round(room)} t`;
      continue;
    }
    if (spec?.kind === "layMines") {
      if (!isShip(unit)) return `only ships lay mines`;
      if (unit.broken) return `${unit.name} is no longer combat effective`;
      if (minesAboard(ctx, unit) <= 0) return `${unit.name} has no mines aboard`;
      if (!isValidPoint(spec.to)) return "an order has an invalid position";
      continue;
    }
    if (spec?.kind === "move" || spec?.kind === "patrol") {
      if (spec.kind === "move" && unit.flight) return `${unit.name} is a flight: send it on patrol or to attack instead`;
      if (spec.kind === "patrol" && !unit.flight) return `only aircraft patrol: send ${unit.name} with a move order instead`;
      // A broken land unit may still move (to pull back); a broken flight stays home.
      if (spec.kind === "patrol" && unit.broken) return `${unit.name} is no longer combat effective`;
      if (!isValidPoint(spec.to)) return "an order has an invalid position";
      continue;
    }
    if (spec?.kind !== "attack") return "unknown kind of order";
    const target = world.units.find((u) => u.id === spec.target);
    if (!target) return `unknown target "${spec.target}"`;
    if (target.side === unit.side) return `${unit.name} cannot attack its own side`;
    if (target.flight && !unit.flight) return `${unit.name} cannot chase aircraft: it fires at them by itself when they come in range`;
    if (unit.broken) return `${unit.name} is no longer combat effective`;
    if (!world.contacts[unit.side].some((c) => c.unit === target.id)) return `the ${unit.side} has not spotted that unit`;
    if (attackRangeM(ctx, unit, target) <= 0) return `${unit.name} has no weapon that can hurt that unit`;
  }
  return null;
}

/**
 * The player's commands logged in an event list, in order, with the tick each
 * was applied before. The computer's orders are left out: it gives them again
 * when the run is replayed.
 */
export function commandsFromEvents(events: readonly SimEvent[]): TimedCommand[] {
  return events
    .filter((e) => e.type === "command" && e.payload?.by !== "ai")
    .map((e) => ({ tick: e.tick, command: cloneData(e.payload!.command as Command) }));
}

/** Where the unit will be once its current orders are done. */
export function plannedEnd(unit: Pick<UnitState, "orders" | "position">): GeoPoint {
  const last = unit.orders[unit.orders.length - 1];
  return copy(last ? last.path[last.path.length - 1]! : unit.position);
}

function copy(p: GeoPoint): GeoPoint {
  return { lon: p.lon, lat: p.lat };
}

function isValidPoint(p: GeoPoint | undefined): boolean {
  const { lon, lat } = p ?? ({} as Partial<GeoPoint>);
  return Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon!) <= 180 && Math.abs(lat!) <= 90;
}

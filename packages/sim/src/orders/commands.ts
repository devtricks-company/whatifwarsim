import { isFixed } from "../supply/levels";
import { cellIndexAt, TerrainClass } from "@whatifsim/geo/grid";
import { craftLiftT, heaviestPlatformT, isCarrier, roomAboardT, shipCarrying, unitWeightT } from "../naval/amphibious";
import { minefieldsToAvoid, minesAboard } from "../naval/mines";
import { isShip } from "../naval/status";
import { attackRangeM } from "../combat/strength";
import { AI_POSTURES, SIDES, type AiModel, type GeoPoint, type Order, type SideId, type SimContext, type SimEvent, type UnitState, type WorldState } from "../core/types";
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
/**
 * Carriers with troops aboard only: a landing ship sails to the water nearest
 * a point, puts the troops ashore and sends them on to it; transport
 * helicopters fly to the point (on land) and set them down there.
 */
export interface LandOrderSpec {
  kind: "land";
  to: GeoPoint;
}
/** Land units only: go to a friendly landing ship with room for it and board it. Always its last order. */
export interface EmbarkOrderSpec {
  kind: "embark";
  /** The landing ship's id. */
  ship: string;
}
/** Transport helicopter flights only: fly to a friendly land unit and take it aboard. */
export interface PickupOrderSpec {
  kind: "pickup";
  /** The land unit's id. */
  troops: string;
}
export type OrderSpec = MoveOrderSpec | AttackOrderSpec | PatrolOrderSpec | LayMinesOrderSpec | LandOrderSpec | EmbarkOrderSpec | PickupOrderSpec;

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
  /**
   * Hand a side to the computer (it starts giving orders at the next tick) or take it back. `doctrine`: how it is to
   * play the side (the context's `ai` if left out); given for a side it already plays, it changes the doctrine.
   */
  | { kind: "setAi"; side: SideId; enabled: boolean; doctrine?: AiModel };

/** Why the computer gave an order: logged with it, so the log can explain it. */
export type AiReason =
  | "withdraw"
  | "breakOff"
  | "engage"
  | "resupply"
  | "reload"
  | "rearm"
  | "sweep"
  | "return"
  | "patrol"
  | "advance"
  | "moveUp"
  | "counterattack";

/**
 * Marks a command as the computer's: `about` is what the reason refers to: another unit (a depot, a unit to
 * resupply, a target) or an objective (one to advance on or take back).
 */
export interface AiOrigin {
  by: "ai";
  reason: AiReason;
  about?: string;
}

/** Marks a command as the scenario's plan, given by the engine: a reinforcement's orders on arrival, or a phase's when it starts. */
export interface PlanOrigin {
  by: "plan";
  /** The phase that gave it, if any. */
  phase?: string;
}

/** Who gave a command other than the player: logged with it, and left out of a replay (which gives it again). */
export type CommandOrigin = AiOrigin | PlanOrigin;

export interface TimedCommand {
  /** Apply before this tick runs. */
  tick: number;
  command: Command;
}

/**
 * Apply a command now, i.e. before the next tick. Routes are planned straight
 * away so they can be shown at once, even while the run is paused.
 * Returns false (and logs `commandRejected` with a reason) when the unit is
 * unknown or aboard a carrier, a position is invalid, the order does not suit
 * the unit (move orders are for land units and ships, patrols for aircraft,
 * laying mines for ships with mines aboard, landing for landing ships and
 * transport helicopters with troops aboard or a pickup before it (helicopters
 * on land only), embarking for land units, as their last order, on a friendly
 * landing ship, and pickups for transport helicopters, of a friendly land
 * unit; both only with room for the unit and for a carrier that can lift its
 * heaviest vehicle), or an attack cannot be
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
 * leaves those commands out (a replay makes them again). So do the orders a
 * reinforcement gets on arrival (origin "plan").
 */
export function applyCommand(world: WorldState, ctx: SimContext, command: Command, origin?: CommandOrigin): boolean {
  if (command.kind === "setAi") {
    const problem = !SIDES.includes(command.side) ? `unknown side "${String(command.side)}"` : command.doctrine ? doctrineProblem(command.doctrine) : null;
    if (problem) {
      emit(world, "commandRejected", { command: cloneData(command), reason: problem });
      return false;
    }
    emit(world, "command", { command: cloneData(command) });
    const state = world.ai[command.side];
    if (!command.enabled) world.ai[command.side] = null;
    else if (!state) world.ai[command.side] = { doctrine: cloneData(command.doctrine ?? ctx.ai), posts: {}, nextThink: world.tick };
    else if (command.doctrine) state.doctrine = cloneData(command.doctrine);
    return true;
  }
  const unit = world.units.find((u) => u.id === command.unit);
  const problem = !unit ? unknownUnit(world, command.unit) : (orderAfterEmbark(unit, command) ?? orderProblem(world, ctx, unit, command.orders, command.kind === "addOrders" ? unit.orders : []));
  if (problem || !unit) {
    emit(world, "commandRejected", { command: cloneData(command), reason: problem ?? "unknown unit", ...origin });
    return false;
  }
  emit(world, "command", { command: cloneData(command), ...origin });
  if (command.kind === "setOrders") unit.orders = [];
  for (const spec of command.orders) unit.orders.push(planOrder(world, ctx, unit, spec));
  return true;
}

/** Why the computer cannot play by a doctrine, or null if it can. */
export function doctrineProblem(d: AiModel): string | null {
  if (!AI_POSTURES.includes(d.posture)) return `unknown posture "${String(d.posture)}"`;
  // A bound is only used on the attack, where it has to take the unit somewhere.
  const positive = { thinkSeconds: d.thinkSeconds, engageRadiusM: d.engageRadiusM, ...(d.posture === "attack" && { boundM: d.boundM }) };
  for (const [k, v] of Object.entries(positive)) if (!(Number.isFinite(v) && v > 0)) return `the doctrine's ${k} must be a positive number`;
  const atLeastZero = { pursuitM: d.pursuitM, postToleranceM: d.postToleranceM, counterattackM: d.counterattackM, boundM: d.boundM, cohesionM: d.cohesionM };
  for (const [k, v] of Object.entries(atLeastZero)) if (!(Number.isFinite(v) && v >= 0)) return `the doctrine's ${k} must be a number of at least 0`;
  const shares = { minAttackStrength: d.minAttackStrength, maxAttackSuppression: d.maxAttackSuppression, resupplyLevel: d.resupplyLevel };
  for (const [k, v] of Object.entries(shares)) if (!(Number.isFinite(v) && v >= 0 && v <= 1)) return `the doctrine's ${k} must be between 0 and 1`;
  return null;
}

function unknownUnit(world: WorldState, id: string): string {
  const ship = shipCarrying(world, id);
  if (!ship) return `unknown unit "${id}"`;
  const unit = ship.embarked.find((u) => u.id === id)!;
  return `${unit.name} is aboard ${ship.name}: order ${ship.name} to land it first`;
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
  if (spec.kind === "pickup") {
    const to = copy(world.units.find((u) => u.id === spec.troops)!.position);
    return { kind: "pickup", id, troops: spec.troops, to, path: route(to).path, blocked: false, next: 0, carry: 0 };
  }
  const to = copy(world.contacts[unit.side].find((c) => c.unit === spec.target)!.position);
  const plan = route(to);
  return { kind: "attack", id, target: spec.target, to, path: plan.path, blocked: plan.blocked, next: 0, engaged: false };
}

/** Why the orders cannot be given to the unit (after the orders it keeps, `kept`), or null if they can. */
export function orderProblem(
  world: WorldState,
  ctx: SimContext,
  unit: UnitState,
  specs: readonly OrderSpec[],
  kept: readonly Order[] = [],
): string | null {
  if (specs.length > 0 && isFixed(unit)) return `${unit.name} is a fixed installation and cannot move or attack`;
  for (const [i, spec] of specs.entries()) {
    if (spec?.kind === "land") {
      if (!isCarrier(unit)) return `only landing ships and transport helicopters land troops`;
      if (unit.broken) return `${unit.name} is no longer combat effective`;
      // Troops picked up by an earlier order count (they may yet be lost: the order then ends with none aboard).
      const pickup = (o: { kind: string }) => o.kind === "pickup";
      if (unit.embarked.length === 0 && !specs.slice(0, i).some(pickup) && !kept.some(pickup)) return `${unit.name} has no troops aboard`;
      if (!isValidPoint(spec.to)) return "an order has an invalid position";
      if (unit.flight && !onLand(ctx, spec.to)) return `${unit.name} can only set troops down on land inside the theater`;
      continue;
    }
    if (spec?.kind === "embark") {
      if (unit.flight || isShip(unit) || isFixed(unit)) return `only land units embark`;
      const ship = world.units.find((u) => u.id === spec.ship);
      if (!ship) return `unknown ship "${spec.ship}"`;
      if (ship.side !== unit.side) return `${unit.name} can only embark on its own side's ships`;
      if (ship.flight && isCarrier(ship)) return `${ship.name} picks troops up itself: order it to pick ${unit.name} up`;
      if (!isCarrier(ship)) return `${ship.name} cannot carry troops`;
      if (i !== specs.length - 1) return `embarking has to be ${unit.name}'s last order`;
      const fit = liftProblem(unit, ship);
      if (fit) return fit;
      continue;
    }
    if (spec?.kind === "pickup") {
      if (!unit.flight || !isCarrier(unit)) return `only transport helicopters pick troops up`;
      if (unit.broken) return `${unit.name} is no longer combat effective`;
      const troops = world.units.find((u) => u.id === spec.troops);
      if (!troops) return unknownUnit(world, spec.troops);
      if (troops.side !== unit.side) return `${unit.name} can only pick up its own side's troops`;
      if (troops.flight || isShip(troops) || isFixed(troops)) return `only land units can be picked up`;
      const fit = liftProblem(troops, unit);
      if (fit) return fit;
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
 * was applied before. The computer's orders, and the plan's (a reinforcement's
 * on arrival), are left out: they are given again when the run is replayed.
 */
export function commandsFromEvents(events: readonly SimEvent[]): TimedCommand[] {
  return events
    .filter((e) => e.type === "command" && e.payload?.by === undefined)
    .map((e) => ({ tick: e.tick, command: cloneData(e.payload!.command as Command) }));
}

/** Why a land unit cannot go aboard a carrier (too heavy for it, or no room left), or null if it can. */
function liftProblem(unit: UnitState, carrier: UnitState): string | null {
  const weight = unitWeightT(unit);
  if (weight === null) return `${unit.name}'s weight is not known, so it cannot be lifted`;
  const heaviest = heaviestPlatformT(unit);
  if (heaviest > craftLiftT(carrier)) return `${unit.name}'s heaviest vehicles (${Math.round(heaviest)} t) are too heavy for ${carrier.name} to lift`;
  const room = roomAboardT(carrier);
  if (weight > room) return `${unit.name} (${Math.round(weight)} t) does not fit: ${carrier.name} has room for ${Math.round(room)} t`;
  return null;
}

/** Where the unit will be once its current orders are done. */
export function plannedEnd(unit: Pick<UnitState, "orders" | "position">): GeoPoint {
  const last = unit.orders[unit.orders.length - 1];
  return copy(last ? last.path[last.path.length - 1]! : unit.position);
}

function copy(p: GeoPoint): GeoPoint {
  return { lon: p.lon, lat: p.lat };
}

/** On a land cell of the grid; without a grid, anywhere. */
function onLand(ctx: SimContext, p: GeoPoint): boolean {
  if (!ctx.grid) return true;
  const i = cellIndexAt(ctx.grid, p);
  return i >= 0 && ctx.grid.terrain[i] !== TerrainClass.Water;
}

function isValidPoint(p: GeoPoint | undefined): boolean {
  const { lon, lat } = p ?? ({} as Partial<GeoPoint>);
  return Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon!) <= 180 && Math.abs(lat!) <= 90;
}

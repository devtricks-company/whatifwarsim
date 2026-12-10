import { attackRangeM } from "../combat/strength";
import type { GeoPoint, Order, SimContext, SimEvent, UnitState, WorldState } from "../core/types";
import { cloneData, emit } from "../core/world";
import { planRoute } from "../terrain/route";

/** An order as the player (or the AI) gives it; the engine adds the id and plans the route. */
export interface MoveOrderSpec {
  kind: "move";
  to: GeoPoint;
}
/** Close on an enemy unit the side has spotted and fight it. */
export interface AttackOrderSpec {
  kind: "attack";
  target: string;
}
export type OrderSpec = MoveOrderSpec | AttackOrderSpec;

/**
 * The only way orders enter the world. Commands are applied between ticks and
 * logged as `command` events, so a run can be replayed exactly from its start
 * state and its event log (see `commandsFromEvents`).
 */
export type Command =
  /** Replace the unit's orders. An empty list means: stop and hold where it is. */
  | { kind: "setOrders"; unit: string; orders: OrderSpec[] }
  /** Queue orders after the ones the unit already has. */
  | { kind: "addOrders"; unit: string; orders: OrderSpec[] };

export interface TimedCommand {
  /** Apply before this tick runs. */
  tick: number;
  command: Command;
}

/**
 * Apply a command now, i.e. before the next tick. Routes are planned straight
 * away so they can be shown at once, even while the run is paused.
 * Returns false (and logs `commandRejected` with a reason) when the unit is
 * unknown, a position is invalid, or an attack cannot be carried out: the
 * target is unknown, on the same side, not spotted by the unit's side, or
 * beyond the unit's weapons, or the unit is broken.
 */
export function applyCommand(world: WorldState, ctx: SimContext, command: Command): boolean {
  const unit = world.units.find((u) => u.id === command.unit);
  const problem = !unit ? `unknown unit "${command.unit}"` : firstProblem(world, ctx, unit, command.orders);
  if (problem || !unit) {
    emit(world, "commandRejected", { command: cloneData(command), reason: problem ?? "unknown unit" });
    return false;
  }
  emit(world, "command", { command: cloneData(command) });
  if (command.kind === "setOrders") unit.orders = [];
  for (const spec of command.orders) unit.orders.push(planOrder(world, ctx, unit, spec));
  return true;
}

function planOrder(world: WorldState, ctx: SimContext, unit: UnitState, spec: OrderSpec): Order {
  const id = `o${world.nextOrderId++}`;
  if (spec.kind === "move") {
    const plan = planRoute(ctx, unit, plannedEnd(unit), spec.to);
    return { kind: "move", id, to: { lon: spec.to.lon, lat: spec.to.lat }, path: plan.path, blocked: plan.blocked, next: 0 };
  }
  const known = world.contacts[unit.side].find((c) => c.unit === spec.target)!.position;
  const to = { lon: known.lon, lat: known.lat };
  const plan = planRoute(ctx, unit, plannedEnd(unit), to);
  return { kind: "attack", id, target: spec.target, to, path: plan.path, blocked: plan.blocked, next: 0, engaged: false };
}

/** Why the orders cannot be given, or null if they can. */
function firstProblem(world: WorldState, ctx: SimContext, unit: UnitState, specs: readonly OrderSpec[]): string | null {
  for (const spec of specs) {
    if (spec?.kind === "move") {
      if (!isValidPoint(spec.to)) return "an order has an invalid position";
      continue;
    }
    if (spec?.kind !== "attack") return "unknown kind of order";
    const target = world.units.find((u) => u.id === spec.target);
    if (!target) return `unknown target "${spec.target}"`;
    if (target.side === unit.side) return `${unit.name} cannot attack its own side`;
    if (unit.broken) return `${unit.name} is no longer combat effective`;
    if (!world.contacts[unit.side].some((c) => c.unit === target.id)) return `the ${unit.side} has not spotted that unit`;
    if (attackRangeM(ctx, unit, target) <= 0) return `${unit.name} has no weapon that can hurt that unit`;
  }
  return null;
}

/** The commands logged in an event list, in order, with the tick each was applied before. */
export function commandsFromEvents(events: readonly SimEvent[]): TimedCommand[] {
  return events.filter((e) => e.type === "command").map((e) => ({ tick: e.tick, command: cloneData(e.payload!.command as Command) }));
}

/** Where the unit will be once its current orders are done. */
function plannedEnd(unit: UnitState): GeoPoint {
  const last = unit.orders[unit.orders.length - 1];
  const p = last ? last.path[last.path.length - 1]! : unit.position;
  return { lon: p.lon, lat: p.lat };
}

function isValidPoint(p: GeoPoint | undefined): boolean {
  const { lon, lat } = p ?? ({} as Partial<GeoPoint>);
  return Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon!) <= 180 && Math.abs(lat!) <= 90;
}

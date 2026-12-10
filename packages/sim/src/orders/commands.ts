import type { GeoPoint, SimContext, SimEvent, UnitState, WorldState } from "../core/types";
import { cloneData, emit } from "../core/world";
import { planRoute } from "../terrain/route";

/** An order as the player (or the AI) gives it; the engine adds the id and plans the route. */
export interface MoveOrderSpec {
  kind: "move";
  to: GeoPoint;
}
export type OrderSpec = MoveOrderSpec;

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
 * Returns false (and logs `commandRejected`) for an unknown unit or a bad position.
 */
export function applyCommand(world: WorldState, ctx: SimContext, command: Command): boolean {
  const unit = world.units.find((u) => u.id === command.unit);
  const problem = !unit ? `unknown unit "${command.unit}"` : command.orders.every(isValidSpec) ? null : "an order has an invalid position";
  if (problem || !unit) {
    emit(world, "commandRejected", { command: cloneData(command), reason: problem ?? "unknown unit" });
    return false;
  }
  emit(world, "command", { command: cloneData(command) });
  if (command.kind === "setOrders") unit.orders = [];
  for (const spec of command.orders) {
    const plan = planRoute(ctx, unit, plannedEnd(unit), spec.to);
    unit.orders.push({
      kind: "move",
      id: `o${world.nextOrderId++}`,
      to: { lon: spec.to.lon, lat: spec.to.lat },
      path: plan.path,
      blocked: plan.blocked,
      next: 0,
    });
  }
  return true;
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

function isValidSpec(spec: OrderSpec): boolean {
  const { lon, lat } = spec.to ?? {};
  return spec.kind === "move" && Number.isFinite(lon) && Number.isFinite(lat) && Math.abs(lon) <= 180 && Math.abs(lat) <= 90;
}

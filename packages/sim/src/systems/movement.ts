import { distanceM, interpolateGreatCircle } from "../core/geo";
import type { GeoPoint, MoveOrder, SimContext, System, UnitState, WorldState } from "../core/types";
import { emit } from "../core/world";
import { planRoute } from "../terrain/route";
import { crawlSpeedKph, unitSpeedKphAt } from "../terrain/speed";

/**
 * Land movement along planned routes.
 *
 * Each tick a unit carries out its first order: it follows the order's path at
 * the march rate of the cell it is in (re-read at least every half cell), so it
 * speeds up on roads and slows in forest, wetland and on slopes. Time left over
 * when an order finishes goes to the next order in the queue.
 *
 * Events: `routeBlocked` (an order starts whose destination cannot be reached),
 * `orderCompleted` (with `remaining`: orders still queued, and `blocked`: it ended
 * at the closest reachable point rather than the destination).
 */
export const movement: System = (world, ctx) => {
  for (const unit of world.units) {
    let budget = world.tickSeconds;
    while (unit.orders.length > 0) {
      const order = unit.orders[0]!;
      if (order.next === 0) startOrder(world, ctx, unit, order);
      budget = advance(ctx, unit, order, budget);
      if (order.next < order.path.length) break;
      unit.orders.shift();
      emit(world, "orderCompleted", { unit: unit.id, order: order.id, remaining: unit.orders.length, blocked: order.blocked });
      if (!(budget > 0)) break;
    }
  }
};

function startOrder(world: WorldState, ctx: SimContext, unit: UnitState, order: MoveOrder): void {
  // The route was planned from where the order was expected to start; replan if the unit is somewhere else.
  const start = order.path[0]!;
  if (start.lon !== unit.position.lon || start.lat !== unit.position.lat) {
    const plan = planRoute(ctx, unit, unit.position, order.to);
    order.path = plan.path;
    order.blocked = plan.blocked;
  }
  order.next = 1;
  if (order.blocked) emit(world, "routeBlocked", { unit: unit.id, order: order.id });
}

/** Move the unit along the order's path for up to `budget` seconds; returns the seconds left. */
function advance(ctx: SimContext, unit: UnitState, order: MoveOrder, budget: number): number {
  const maxStepM = ctx.grid ? ctx.grid.cellSizeM / 2 : Infinity;
  while (budget > 0 && order.next < order.path.length) {
    const target = order.path[order.next]!;
    const remaining = distanceM(unit.position, target);
    if (remaining === 0) {
      order.next++;
      continue;
    }
    const kph = marchRateKph(ctx, unit, target);
    if (!(kph > 0)) return 0;
    const v = kph / 3.6;
    const stepM = Math.min(remaining, maxStepM);
    const t = stepM / v;
    if (t <= budget) {
      if (stepM === remaining) {
        unit.position = copy(target);
        order.next++;
      } else {
        unit.position = interpolateGreatCircle(unit.position, target, stepM / remaining);
      }
      budget -= t;
    } else {
      unit.position = interpolateGreatCircle(unit.position, target, (budget * v) / remaining);
      budget = 0;
    }
  }
  return budget;
}

/**
 * Rate for the next stretch: that of the cell the unit is in. On ground it
 * cannot normally cross (e.g. a corner of a lake cut by a straight segment)
 * it uses the rate of the cell it is heading for, or else its slowest rate.
 */
function marchRateKph(ctx: SimContext, unit: UnitState, target: GeoPoint): number {
  const here = unitSpeedKphAt(ctx, unit, unit.position);
  if (here > 0) return here;
  const there = unitSpeedKphAt(ctx, unit, target);
  if (there > 0) return there;
  return Math.min(crawlSpeedKph(ctx.movement[unit.mobility]), unit.maxSpeedKph);
}

function copy(p: GeoPoint): GeoPoint {
  return { lon: p.lon, lat: p.lat };
}

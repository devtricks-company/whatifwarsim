import { distanceM, interpolateGreatCircle } from "../core/geo";
import { attackRangeM } from "../combat/strength";
import type { AttackOrder, GeoPoint, Order, SimContext, System, UnitState, WorldState } from "../core/types";
import { emit } from "../core/world";
import { isFixed, reportShortages } from "../supply/levels";
import { shipCarrying } from "../naval/amphibious";
import { minefieldsToAvoid, routeCrosses } from "../naval/mines";
import { planRoute } from "../terrain/route";
import { unitCrawlKph, unitSpeedKphAt } from "../terrain/speed";

/**
 * Land and sea movement along planned routes (flights fly in the `flight` system).
 *
 * Each tick a unit carries out its first order: it follows the order's path at
 * the march rate of the cell it is in (re-read at least every half cell), so it
 * speeds up on roads and slows in forest, wetland and on slopes. A ship keeps
 * its own speed on the water. Time left over when an order finishes goes to the
 * next order in the queue.
 *
 * A lay-mines order follows its route like a move order, then waits at its
 * end: the `mines` system lays the mines there and ends the order. So do a
 * landing ship's land order and a land unit's embark order: the
 * `amphibious` system puts the troops ashore or takes the unit aboard, and
 * ends them. An embark order's route is always planned afresh when it
 * (re)starts, as the ship may have moved on. Their routes end short of
 * where they lead (the ship at the water's edge, the unit on the shore),
 * which is expected: no `routeBlocked` for them.
 *
 * An attack order follows a route toward where the side last saw the target
 * until within `standoff` × the unit's weapon range against it, then halts
 * (`engaged`; the combat system does the firing). It stays engaged until the
 * target is out of full weapon range, and replans when the target's known
 * position moves away from the end of its route. It ends when the target is
 * destroyed, the side forgets it, or the unit has nothing left that can hurt it.
 *
 * Fuel: a unit with fuel (`fuel` not null) burns one full tank per
 * `fuelRangeKm` driven and stops where it runs dry, keeping its orders until
 * it is refuelled. Fixed installations never move, nor do units not ready yet
 * (`readyAt`): their orders wait.
 *
 * Events: `routeBlocked` (an order starts whose destination cannot be reached),
 * `orderCompleted` (with `remaining`: orders still queued; `blocked`: it ended
 * at the closest reachable point rather than the destination; and for an attack
 * order `outcome`: "destroyed", "lost" (also when the target went aboard a
 * ship) or "noWeapons"), `fuelLow` and `fuelOut`
 * (its fuel fell below the supply model's low level, or ran out).
 */
export const movement: System = (world, ctx) => {
  for (const unit of world.units) {
    if (unit.flight || isFixed(unit) || unit.readyAt !== null) continue;
    const rangeM = unit.fuel === null || unit.fuelRangeKm === null ? null : unit.fuelRangeKm * 1000;
    // Distance its fuel still takes it, metres.
    const reach = { m: rangeM === null ? Infinity : unit.fuel! * rangeM };
    const before = reach.m;
    moveUnit(world, ctx, unit, reach);
    if (rangeM === null || !(reach.m < before)) continue;
    unit.fuel = reach.m <= 1e-6 ? 0 : reach.m / rangeM;
    reportShortages(world, unit, ctx.supply);
  }
};

/** Carry out the unit's orders for one tick, driving at most `reach.m` metres (what its fuel allows). */
function moveUnit(world: WorldState, ctx: SimContext, unit: UnitState, reach: { m: number }): void {
  let budget = world.tickSeconds;
  while (unit.orders.length > 0) {
    const order = unit.orders[0]!;
    if (order.kind === "attack") {
      const outcome = attackOutcome(world, ctx, unit, order);
      if (outcome) {
        unit.orders.shift();
        emit(world, "orderCompleted", { unit: unit.id, order: order.id, remaining: unit.orders.length, blocked: false, target: order.target, outcome });
        continue;
      }
      if (order.engaged) break;
      if (order.next === 0) startOrder(world, ctx, unit, order);
      advance(ctx, unit, order, budget, reach);
      // Attack orders never end by arriving: the unit waits at the end of its route for the target to come into range.
      break;
    }
    if (order.kind === "layMines" || order.kind === "land" || order.kind === "embark") {
      if (order.next === 0) startOrder(world, ctx, unit, order);
      advance(ctx, unit, order, budget, reach);
      // Ends once its mines are laid (in the `mines` system), or its troops are ashore or it is aboard (`amphibious`).
      break;
    }
    if (order.next === 0) startOrder(world, ctx, unit, order);
    budget = advance(ctx, unit, order, budget, reach);
    if (order.next < order.path.length) break;
    unit.orders.shift();
    emit(world, "orderCompleted", { unit: unit.id, order: order.id, remaining: unit.orders.length, blocked: order.blocked });
    if (!(budget > 0)) break;
  }
}

/**
 * Why an attack order is over, or null while it goes on. Also decides whether
 * the unit is in range (`engaged`) and moves the route's end to where the
 * target was last seen.
 */
function attackOutcome(world: WorldState, ctx: SimContext, unit: UnitState, order: AttackOrder): "destroyed" | "lost" | "noWeapons" | null {
  const target = world.units.find((u) => u.id === order.target);
  if (!target) return shipCarrying(world, order.target) ? "lost" : "destroyed";
  const contact = world.contacts[unit.side].find((c) => c.unit === order.target);
  if (!contact) return "lost";
  const rangeM = attackRangeM(ctx, unit, target);
  if (rangeM <= 0) return "noWeapons";

  const d = distanceM(unit.position, contact.position);
  const wasEngaged = order.engaged;
  // Hysteresis: close to the standoff distance, but only pull out once beyond full range.
  order.engaged = wasEngaged ? d <= rangeM : d <= rangeM * ctx.combat.standoff;
  if (wasEngaged && !order.engaged) order.next = 0;
  const replanM = Math.max(500, ctx.grid?.cellSizeM ?? 0);
  if (!order.engaged && order.next > 0 && distanceM(order.to, contact.position) > replanM) order.next = 0;
  if (order.next === 0) order.to = { lon: contact.position.lon, lat: contact.position.lat };
  return null;
}

function startOrder(world: WorldState, ctx: SimContext, unit: UnitState, order: Order): void {
  // A move order's route was planned from where the order was expected to start: replan if the unit is
  // somewhere else, or if it crosses a minefield found since. An attack order (re)starts toward where the
  // target was last seen, an embark order toward where the ship will be: always replan.
  const start = order.path[0]!;
  const avoid = minefieldsToAvoid(world, unit);
  if (
    order.kind === "attack" ||
    order.kind === "embark" ||
    start.lon !== unit.position.lon ||
    start.lat !== unit.position.lat ||
    avoid.some((a) => routeCrosses(unit, order, a))
  ) {
    const plan = planRoute(ctx, unit, unit.position, order.to, avoid);
    order.path = plan.path;
    order.blocked = plan.blocked;
  }
  order.next = 1;
  if (order.blocked && order.kind !== "land" && order.kind !== "embark") emit(world, "routeBlocked", { unit: unit.id, order: order.id });
}

/**
 * Move the unit along the order's path for up to `budget` seconds and at most
 * `reach.m` metres (its fuel), taking the distance off `reach`; returns the
 * seconds left (0 once out of fuel).
 */
function advance(ctx: SimContext, unit: UnitState, order: Order, budget: number, reach: { m: number }): number {
  const maxStepM = ctx.grid ? ctx.grid.cellSizeM / 2 : Infinity;
  while (budget > 0 && order.next < order.path.length) {
    const target = order.path[order.next]!;
    const remaining = distanceM(unit.position, target);
    if (remaining === 0) {
      order.next++;
      continue;
    }
    if (reach.m <= 1e-6) return 0;
    const kph = marchRateKph(ctx, unit, target);
    if (!(kph > 0)) return 0;
    const v = kph / 3.6;
    const stepM = Math.min(remaining, maxStepM, reach.m);
    const t = stepM / v;
    if (t <= budget) {
      if (stepM === remaining) {
        unit.position = copy(target);
        order.next++;
      } else {
        unit.position = interpolateGreatCircle(unit.position, target, stepM / remaining);
      }
      budget -= t;
      reach.m -= stepM;
    } else {
      unit.position = interpolateGreatCircle(unit.position, target, (budget * v) / remaining);
      reach.m -= budget * v;
      budget = 0;
    }
  }
  return budget;
}

/**
 * Rate for the next stretch: that of the cell the unit is in. On a cell it
 * cannot normally cross (e.g. a corner of a lake, or for a ship a corner of
 * a headland, cut by a straight segment) it uses the rate of the cell it is
 * heading for, or else its crawl rate (`unitCrawlKph`).
 */
function marchRateKph(ctx: SimContext, unit: UnitState, target: GeoPoint): number {
  const here = unitSpeedKphAt(ctx, unit, unit.position);
  if (here > 0) return here;
  const there = unitSpeedKphAt(ctx, unit, target);
  if (there > 0) return there;
  return unitCrawlKph(ctx, unit);
}

function copy(p: GeoPoint): GeoPoint {
  return { lon: p.lon, lat: p.lat };
}

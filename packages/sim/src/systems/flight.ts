import { outOfWeapons, rangeBetweenM, rearm, secondsHome } from "../air/status";
import { attackRangeM } from "../combat/strength";
import { distanceM, interpolateGreatCircle } from "../core/geo";
import type { AttackOrder, FlightState, GeoPoint, Order, ReturnReason, SimContext, System, UnitState, WorldState } from "../core/types";
import { emit } from "../core/world";
import { shipCarrying } from "../naval/amphibious";

/**
 * Flights: aircraft take off, fly their orders, turn for home and are turned
 * around on the ground. Aircraft fly straight lines at their cruise speed and
 * altitude (helicopters fly low); land units move in the `movement` system.
 *
 * - A flight "ready" at its base takes off as soon as it has an order (and,
 *   if it was not ready at H-hour, once its `readyAt` has passed).
 * - In the air it burns one second of fuel per second and flies its first order:
 *   - attack: toward where its side last saw the target, until within
 *     `standoff` × the reach of its weapons with rounds left, then holds there
 *     (`engaged`; the combat system does the firing). It follows the target as
 *     the side's picture of it moves, and ends like a land unit's attack:
 *     "destroyed", "lost" or "noWeapons".
 *   - patrol: to the station, then holds over it (`onStation`). It never ends.
 *   - land (transport helicopters with troops aboard): to the point, then
 *     holds over it while the `amphibious` system sets the troops down, which
 *     ends the order.
 *   - pickup (transport helicopters): to its side's land unit, following it
 *     as it moves, then holds over it while the `amphibious` system takes it
 *     aboard, which ends the order.
 * - It turns for home ("returning") when it has no orders left, when every
 *   weapon with a load is empty (unless it has troops aboard or is picking
 *   them up: its weapons are not what it is there for), or when its fuel is down to
 *   (1 + `fuelReserve`) × the time it needs to fly home. Its orders stay
 *   queued; one with no orders left turns back as soon as it is given some.
 * - Home again it lands, is refuelled and rearmed for `turnaroundSeconds`, and
 *   is ready again; with orders still queued it takes off at once.
 *
 * Events: `tookOff`, `onStation`, `returning` (with `reason`: "orders",
 * "fuel" or "weapons"), `landed` (with `readyAt`), `flightReady`, and
 * `orderCompleted` as for land units.
 */
export const flight: System = (world, ctx) => {
  for (const unit of world.units) {
    const f = unit.flight;
    if (!f) continue;
    if (f.status === "turnaround" && world.time >= f.readyAt) {
      rearm(unit);
      f.fuelSeconds = f.enduranceSeconds;
      f.status = "ready";
      emit(world, "flightReady", { unit: unit.id });
    }
    if (f.status === "ready") {
      if (unit.orders.length === 0 || unit.readyAt !== null) continue;
      f.status = "airborne";
      restartFirstOrder(unit);
      emit(world, "tookOff", { unit: unit.id });
    } else if (f.status === "returning" && f.returnReason === "orders" && unit.orders.length > 0) {
      // Sent home only for want of orders: new ones turn it back.
      f.status = "airborne";
      f.returnReason = null;
      restartFirstOrder(unit);
    }
    if (f.status === "airborne") flyOrders(world, ctx, unit, f);
    if (f.status === "returning") flyHome(world, ctx, unit, f);
    if (f.status === "airborne" || f.status === "returning") f.fuelSeconds = Math.max(0, f.fuelSeconds - world.tickSeconds);
  }
};

function flyOrders(world: WorldState, ctx: SimContext, unit: UnitState, f: FlightState): void {
  // Attack orders that are over make way for the next order.
  for (let order = unit.orders[0]; order?.kind === "attack"; order = unit.orders[0]) {
    const outcome = attackOutcome(world, ctx, unit, order);
    if (!outcome) break;
    unit.orders.shift();
    emit(world, "orderCompleted", { unit: unit.id, order: order.id, remaining: unit.orders.length, blocked: false, target: order.target, outcome });
  }

  const reason = returnReason(world, unit, f, ctx);
  if (reason) {
    f.status = "returning";
    f.returnReason = reason;
    emit(world, "returning", { unit: unit.id, reason });
    return;
  }

  const order = unit.orders[0]!;
  if (order.next === 0) startOrder(unit, order);
  // Move orders are for land units: applyCommand never gives one to a flight.
  if (order.kind === "attack") {
    if (!order.engaged && flyToward(unit, order.to, f.cruiseKph, world.tickSeconds)) order.next = order.path.length;
  } else if (order.kind === "land") {
    if (order.next < order.path.length && flyToward(unit, order.to, f.cruiseKph, world.tickSeconds)) order.next = order.path.length;
  } else if (order.kind === "pickup") {
    // Its own side's troops: it knows where they are, and follows them.
    const troops = world.units.find((u) => u.id === order.troops);
    if (troops && distanceM(order.to, troops.position) > 0) {
      order.to = copy(troops.position);
      order.path = [copy(unit.position), copy(order.to)];
      order.next = 1;
    }
    if (order.next < order.path.length && flyToward(unit, order.to, f.cruiseKph, world.tickSeconds)) order.next = order.path.length;
  } else if (order.kind === "patrol" && !order.onStation && flyToward(unit, order.to, f.cruiseKph, world.tickSeconds)) {
    order.onStation = true;
    order.next = order.path.length;
    emit(world, "onStation", { unit: unit.id, order: order.id });
  }
}

/** Why the flight must turn for home now, or null to fly on. */
function returnReason(world: WorldState, unit: UnitState, f: FlightState, ctx: SimContext): ReturnReason | null {
  if (outOfWeapons(unit) && unit.embarked.length === 0 && unit.orders[0]?.kind !== "pickup") return "weapons";
  if (unit.orders.length === 0) return "orders";
  // After one more tick of flying away it must still have the fuel to get home with the reserve.
  if (f.fuelSeconds - world.tickSeconds <= (1 + ctx.air.fuelReserve) * secondsHome(unit, f)) return "fuel";
  return null;
}

function flyHome(world: WorldState, ctx: SimContext, unit: UnitState, f: FlightState): void {
  if (!flyToward(unit, f.base, f.cruiseKph, world.tickSeconds)) return;
  f.status = "turnaround";
  f.returnReason = null;
  f.readyAt = world.time + ctx.air.turnaroundSeconds;
  unit.firing = [];
  emit(world, "landed", { unit: unit.id, readyAt: f.readyAt });
}

/**
 * Why an aircraft's attack order is over, or null while it goes on. Also
 * decides whether the flight is within reach (`engaged`) and moves the end of
 * its flight path to where the target was last seen.
 */
function attackOutcome(world: WorldState, ctx: SimContext, unit: UnitState, order: AttackOrder): "destroyed" | "lost" | "noWeapons" | null {
  const target = world.units.find((u) => u.id === order.target);
  if (!target) return shipCarrying(world, order.target) ? "lost" : "destroyed";
  const contact = world.contacts[unit.side].find((c) => c.unit === order.target);
  if (!contact) return "lost";
  const reachM = attackRangeM(ctx, unit, target);
  if (reachM <= 0) return "noWeapons";

  // Range to where the target was last seen, at the height it flies (or 0 on the ground).
  const d = rangeBetweenM(ctx, unit, { position: contact.position, flight: target.flight });
  const wasEngaged = order.engaged;
  // Hysteresis, as for land units: close to the standoff distance, pull out only beyond full reach.
  order.engaged = wasEngaged ? d <= reachM : d <= reachM * ctx.combat.standoff;
  if (order.next > 0 && distanceM(order.to, contact.position) > REPLAN_M) {
    order.to = copy(contact.position);
    order.path = [copy(unit.position), copy(order.to)];
    order.next = 1;
  }
  if (order.next === 0) order.to = copy(contact.position);
  return null;
}

/** The target's known position may drift this far from where the flight is heading before it turns toward the new one, metres. */
const REPLAN_M = 500;

/** Start (or restart) an order from where the flight is: a straight line to its point. */
function startOrder(unit: UnitState, order: Order): void {
  order.path = [copy(unit.position), copy(order.to)];
  order.next = 1;
  if (order.kind === "patrol") order.onStation = false;
  if (order.kind === "attack") order.engaged = false;
}

/** After taking off or turning back: the first order starts again from where the flight is. */
function restartFirstOrder(unit: UnitState): void {
  const order = unit.orders[0];
  if (order) order.next = 0;
}

/** Fly toward a point at cruise speed for `seconds`; true once there (it then holds over the point). */
function flyToward(unit: UnitState, to: GeoPoint, cruiseKph: number, seconds: number): boolean {
  const d = distanceM(unit.position, to);
  const stepM = (cruiseKph / 3.6) * seconds;
  // Within a millimetre counts as there: rounding in the steps before must not cost a whole tick.
  if (d <= stepM + 0.001) {
    unit.position = copy(to);
    return true;
  }
  unit.position = interpolateGreatCircle(unit.position, to, stepM / d);
  return false;
}

function copy(p: GeoPoint): GeoPoint {
  return { lon: p.lon, lat: p.lat };
}

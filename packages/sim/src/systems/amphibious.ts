import { distanceM } from "../core/geo";
import type { EmbarkOrder, LandOrder, SimContext, System, UnitState, WorldState } from "../core/types";
import { emit } from "../core/world";
import { beachFor, landingRateTPerHour, roomAboardT, unitWeightT } from "../naval/amphibious";
import { planOrder, plannedEnd } from "../orders/commands";
import { isMoving } from "./combat";

/**
 * Landings and embarking, after `movement` (and `mines`):
 *
 * - **Landing.** A landing ship at the end of a land order's route (on the
 *   water nearest the point it was sent to) picks its beach: the land within
 *   the naval model's `shoreRangeM` nearest that point (see `beachFor`). It
 *   puts the units aboard ashore there one after another, in the order they
 *   boarded, at its landing rate (`landingTPerHour` of each ship left): each
 *   unit lands whole once that many tonnes have gone ashore. A unit landed
 *   further than a cell (or, without a grid, a metre) from the point is sent
 *   on to it. The order ends when none are left aboard, or at once if there
 *   is no land in reach.
 * - **Embarking.** A land unit with an embark order boards its ship once
 *   within `shoreRangeM` of it while the ship is at a halt and not busy
 *   landing troops, at the ship's landing rate (shared by the units boarding it in the same tick, in the
 *   order they are listed). It then leaves the world's unit list for the
 *   ship's `embarked` list, with no orders. While the ship sails on, its
 *   route is planned again toward where the ship is headed. The order ends,
 *   without boarding, when the ship is gone or has no room left for it, or
 *   when the unit's route ends out of reach of the ship.
 *
 * Units aboard neither see, are seen, fight nor take supplies; they share
 * their ship's losses (see `applyLosses`).
 *
 * Events: `unitLanded` (a unit came ashore: the `ship` and the beach, `at`),
 * and `orderCompleted` with an `outcome`: for a land order "landed" (with
 * how many units, `count`), "nothingAboard" (all lost on the way) or
 * "noBeach"; for an embark order "embarked", "shipGone", "noRoom" or
 * "outOfReach" (with the `ship`).
 */
export const amphibious: System = (world, ctx) => {
  // Units landed this tick are added at the end of the list; they have no embark order to look at.
  for (const ship of [...world.units]) {
    const order = ship.orders[0];
    if (order?.kind === "land" && order.next > 0 && order.next >= order.path.length) land(world, ctx, ship, order);
  }
  const room = new Map<string, number>();
  const boarded = new Set<string>();
  for (const unit of world.units) {
    const order = unit.orders[0];
    if (order?.kind === "embark") board(world, ctx, unit, order, room, boarded);
  }
  if (boarded.size > 0) world.units = world.units.filter((u) => !boarded.has(u.id));
};

function land(world: WorldState, ctx: SimContext, ship: UnitState, order: LandOrder): void {
  if (ship.embarked.length === 0) return finish(world, ship, order, order.landed > 0 ? "landed" : "nothingAboard");
  order.beach ??= beachFor(ctx, ship.position, order.to);
  const beach = order.beach;
  if (!beach) return finish(world, ship, order, "noBeach");
  order.carry += (landingRateTPerHour(ship) * world.tickSeconds) / 3600;
  while (ship.embarked.length > 0) {
    const unit = ship.embarked[0]!;
    const weight = unitWeightT(unit) ?? 0;
    if (order.carry < weight) break;
    order.carry -= weight;
    ship.embarked.shift();
    unit.position = { lon: beach.lon, lat: beach.lat };
    world.units.push(unit);
    order.landed++;
    emit(world, "unitLanded", { unit: unit.id, ship: ship.id, at: { lon: beach.lon, lat: beach.lat } });
    const closeM = ctx.grid ? ctx.grid.cellSizeM : 1;
    if (distanceM(beach, order.to) > closeM) unit.orders = [planOrder(world, ctx, unit, { kind: "move", to: order.to })];
  }
  if (ship.embarked.length === 0) finish(world, ship, order, "landed");
}

function finish(world: WorldState, ship: UnitState, order: LandOrder, outcome: "landed" | "nothingAboard" | "noBeach"): void {
  ship.orders.shift();
  emit(world, "orderCompleted", { unit: ship.id, order: order.id, remaining: ship.orders.length, blocked: order.blocked, outcome, count: order.landed });
}

function board(world: WorldState, ctx: SimContext, unit: UnitState, order: EmbarkOrder, room: Map<string, number>, boarded: Set<string>): void {
  const ship = world.units.find((u) => u.id === order.ship);
  if (!ship) return stop(world, unit, order, "shipGone");
  const weight = unitWeightT(unit) ?? Infinity;
  if (weight > roomAboardT(ship)) return stop(world, unit, order, "noRoom");
  const reachM = ctx.naval.shoreRangeM;
  const shipAtHalt = !isMoving(ship) && ship.orders[0]?.kind !== "land";
  if (!shipAtHalt || distanceM(unit.position, ship.position) > reachM) {
    // Follow the ship: plan again (in `movement`) toward where it is now headed.
    const end = plannedEnd(ship);
    const replanM = Math.max(500, ctx.grid?.cellSizeM ?? 0);
    if (order.next > 0 && distanceM(order.to, end) > replanM) {
      order.to = end;
      order.next = 0;
      return;
    }
    // At the end of its route, out of reach of a ship that has stopped: it cannot get closer.
    if (shipAtHalt && ship.orders.length === 0 && order.next > 0 && order.next >= order.path.length) stop(world, unit, order, "outOfReach");
    return;
  }
  const left = room.get(ship.id) ?? (landingRateTPerHour(ship) * world.tickSeconds) / 3600;
  const need = weight - order.carry;
  if (left < need) {
    order.carry += left;
    room.set(ship.id, 0);
    return;
  }
  room.set(ship.id, left - need);
  order.carry = weight;
  unit.orders = [];
  unit.firing = [];
  unit.resupplying = null;
  unit.position = { lon: ship.position.lon, lat: ship.position.lat };
  ship.embarked.push(unit);
  boarded.add(unit.id);
  emit(world, "orderCompleted", { unit: unit.id, order: order.id, remaining: 0, blocked: false, outcome: "embarked", ship: ship.id });
}

function stop(world: WorldState, unit: UnitState, order: EmbarkOrder, outcome: "shipGone" | "noRoom" | "outOfReach"): void {
  unit.orders.shift();
  emit(world, "orderCompleted", { unit: unit.id, order: order.id, remaining: unit.orders.length, blocked: order.blocked, outcome, ship: order.ship });
}

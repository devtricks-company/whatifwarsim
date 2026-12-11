import type { System } from "../core/types";
import { emit } from "../core/world";
import { applyCommand } from "../orders/commands";

/**
 * Units joining the fight after H-hour. Runs first in the tick, so the
 * computer reviews them and they move in the tick they join.
 *
 * - A unit not ready yet (`readyAt`) becomes ready once the clock reaches its
 *   time: from then on it carries out its orders (a flight takes off).
 * - A reinforcement arrives once the clock reaches its `arrivesAt`: it joins
 *   the end of the unit list where it stands (a flight at its base, ready),
 *   with the units aboard it, and is given its orders as the scenario's plan
 *   (logged as a command from the plan, which a replay leaves out: the
 *   arrival gives them again). Orders that no longer fit, e.g. an attack on a
 *   unit its side has not spotted, are rejected as a player's would be.
 *
 * Events: `unitReady` and `arrived` (with the unit and its side).
 */
export const arrivals: System = (world, ctx) => {
  for (const unit of world.units) {
    if (unit.readyAt === null || world.time < unit.readyAt) continue;
    unit.readyAt = null;
    emit(world, "unitReady", { unit: unit.id, side: unit.side });
  }
  while (world.reinforcements.length > 0 && world.reinforcements[0]!.arrivesAt <= world.time) {
    const { unit, orders } = world.reinforcements.shift()!;
    world.units.push(unit);
    emit(world, "arrived", { unit: unit.id, side: unit.side });
    if (orders.length > 0) applyCommand(world, ctx, { kind: "setOrders", unit: unit.id, orders }, { by: "plan" });
  }
};

import { distanceM, interpolateGreatCircle } from "../core/geo";
import type { System } from "../core/types";
import { emit } from "../core/world";

/**
 * Milestone 1 movement: straight great-circle travel toward `destination` at
 * `speedKph`. Emits `arrived` and clears the destination on arrival.
 * Milestone 2 adds terrain and road costs, sea and air movement.
 */
export const movement: System = (world) => {
  for (const unit of world.units) {
    const destination = unit.destination;
    const speedKph = unit.speedKph ?? 0;
    if (!destination || !(speedKph > 0)) continue;

    const stepM = (speedKph / 3.6) * world.tickSeconds;
    const remainingM = distanceM(unit.position, destination);
    if (remainingM <= stepM) {
      unit.position = { lon: destination.lon, lat: destination.lat };
      delete unit.destination;
      emit(world, "arrived", { unit: unit.id });
    } else {
      unit.position = interpolateGreatCircle(unit.position, destination, stepM / remainingM);
    }
  }
};

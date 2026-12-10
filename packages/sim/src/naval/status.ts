import type { UnitState } from "../core/types";

/** A ship unit: sails on water only, at its own speed (`maxSpeedKph`). */
export function isShip(unit: Pick<UnitState, "mobility">): boolean {
  return unit.mobility === "sea";
}

import { cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo";
import { SIDES, type SideId } from "@whatifsim/sim";
import { countryName, SIDE_ROLE } from "./countries";
import { unitKind } from "./forces";
import { inventoryLines, ownedPlatforms, platformsInUse } from "./inventory";
import { isCoast } from "./placement";
import { inZone } from "./zones";
import type { Scenario } from "./types";

/** Something that has to be fixed in the Editor before the scenario can run. */
export interface ForceProblem {
  side: SideId;
  /** The unit it is about, if any. */
  unit?: string;
  /** The airbase it is about, if any. */
  airbase?: string;
  message: string;
}

/**
 * What stops the forces from running as they are: a side fielding more of a
 * platform than its country owns, a unit or airbase outside its side's
 * deploy zone, a land unit or airbase in the water, a ship on dry land
 * (alongside a quay is fine), ships without a baked theater to sail on, and
 * a flight not based at one of its side's airbases. Units aboard go where
 * their carrier goes, so only the carrier is checked; a flight stands at its
 * airbase, so only the airbase is.
 */
export function forceProblems(scenario: Pick<Scenario, "sides" | "units" | "zones" | "airbases">, grid: TheaterGrid | null): ForceProblem[] {
  const problems: ForceProblem[] = [];
  for (const side of SIDES) {
    const owned = ownedPlatforms(scenario.sides[side].country);
    if (!owned) continue;
    const country = countryName(scenario.sides[side].country!);
    for (const line of inventoryLines(owned, platformsInUse(scenario.units, side))) {
      if (line.used <= line.owned) continue;
      problems.push({ side, message: `The ${SIDE_ROLE[side].toLowerCase()}'s forces use ${line.used} × ${line.name}; ${country} has ${line.owned}.` });
    }
  }
  for (const b of scenario.airbases) {
    const role = SIDE_ROLE[b.side].toLowerCase();
    if (!inZone(scenario.zones[b.side], b.position)) problems.push({ side: b.side, airbase: b.id, message: `${b.name} lies outside the ${role}'s deploy zone.` });
    const index = grid ? cellIndexAt(grid, b.position) : -1;
    if (grid && index >= 0 && grid.terrain[index] === TerrainClass.Water) problems.push({ side: b.side, airbase: b.id, message: `${b.name} lies in the water.` });
  }
  for (const u of scenario.units) {
    const role = SIDE_ROLE[u.side].toLowerCase();
    const kind = unitKind(u.template);
    if (kind === "flight") {
      if (!scenario.airbases.some((b) => b.id === u.airbase && b.side === u.side)) {
        problems.push({ side: u.side, unit: u.id, message: `${u.name} has no airbase: move it to one of the ${role}'s airbases.` });
      }
      continue;
    }
    if (!inZone(scenario.zones[u.side], u.position)) problems.push({ side: u.side, unit: u.id, message: `${u.name} stands outside the ${role}'s deploy zone.` });
    if (kind === "ship" && !grid) {
      problems.push({ side: u.side, unit: u.id, message: `${u.name} needs a baked theater to sail on: bake the terrain.` });
      continue;
    }
    if (!grid) continue;
    const index = cellIndexAt(grid, u.position);
    if (index < 0) {
      if (kind === "ship") problems.push({ side: u.side, unit: u.id, message: `${u.name} is outside the baked theater.` });
      continue;
    }
    const water = grid.terrain[index] === TerrainClass.Water;
    if (kind !== "ship" && water) problems.push({ side: u.side, unit: u.id, message: `${u.name} stands in the water.` });
    if (kind === "ship" && !water && !isCoast(grid, index)) problems.push({ side: u.side, unit: u.id, message: `${u.name} is on dry land.` });
  }
  return problems;
}

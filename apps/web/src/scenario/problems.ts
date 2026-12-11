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
  /** The unit it is about; absent for a side's inventory. */
  unit?: string;
  message: string;
}

/**
 * What stops the forces from running as they are: a side fielding more of a
 * platform than its country owns, a unit outside its side's deploy zone, a
 * land unit in the water, a ship on dry land (alongside a quay is fine), and
 * ships without a baked theater to sail on. Units aboard go where their
 * carrier goes, so only the carrier is checked.
 */
export function forceProblems(scenario: Pick<Scenario, "sides" | "units" | "zones">, grid: TheaterGrid | null): ForceProblem[] {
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
  for (const u of scenario.units) {
    const role = SIDE_ROLE[u.side].toLowerCase();
    if (!inZone(scenario.zones[u.side], u.position)) problems.push({ side: u.side, unit: u.id, message: `${u.name} stands outside the ${role}'s deploy zone.` });
    const kind = unitKind(u.template);
    if (kind === "flight") continue;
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

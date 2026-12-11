import type { TheaterGrid } from "@whatifsim/geo";
import type { GeoPoint, VictoryRules } from "@whatifsim/sim";
import { airbaseSpot, type Spot } from "./forces";
import type { ScenarioObjective, VictoryConditions } from "./types";

/** Radii an objective can have, km. */
export const OBJECTIVE_RADII_KM = [0.5, 1, 2, 3, 5, 10] as const;
export const DEFAULT_OBJECTIVE_RADIUS_KM = 2;

/** Where an objective placed at `p` goes: the land cell nearest the point, as long as that is close by. */
export function objectiveSpot(p: GeoPoint, grid: TheaterGrid | null): Spot {
  const spot = airbaseSpot(p, grid);
  return spot.ok ? spot : { ok: false, reason: "Objectives go on land: click on land." };
}

/** "Objective A", "Objective B"…, then "Objective 27"…: the first name no objective has. */
export function newObjectiveName(objectives: readonly ScenarioObjective[]): string {
  const taken = new Set(objectives.map((o) => o.name));
  for (let n = 0; ; n++) {
    const name = `Objective ${n < 26 ? String.fromCharCode(65 + n) : n + 1}`;
    if (!taken.has(name)) return name;
  }
}

/** The objectives with a new one at `position`. */
export function withNewObjective(objectives: readonly ScenarioObjective[], position: GeoPoint, radiusKm = DEFAULT_OBJECTIVE_RADIUS_KM): ScenarioObjective[] {
  const taken = new Set(objectives.map((o) => o.id));
  let n = 1;
  while (taken.has(`obj-${n}`)) n++;
  return [...objectives, { id: `obj-${n}`, name: newObjectiveName(objectives), position, radiusKm }];
}

export function withObjectiveMoved(objectives: readonly ScenarioObjective[], id: string, position: GeoPoint): ScenarioObjective[] {
  return objectives.map((o) => (o.id === id ? { ...o, position } : o));
}

export function withObjectiveRadius(objectives: readonly ScenarioObjective[], id: string, radiusKm: number): ScenarioObjective[] {
  return objectives.map((o) => (o.id === id ? { ...o, radiusKm } : o));
}

export function withObjectiveRemoved(objectives: readonly ScenarioObjective[], id: string): ScenarioObjective[] {
  return objectives.filter((o) => o.id !== id);
}

/** How many objectives the attacker has to hold at once. */
export function objectivesNeeded(victory: VictoryConditions, count: number): number {
  return victory.needed === "all" ? count : victory.needed;
}

/** The engine's victory rules for the scenario; null without objectives (the run is then never decided). */
export function victoryRules(victory: VictoryConditions, count: number): VictoryRules | null {
  if (count === 0) return null;
  return { needed: Math.min(count, objectivesNeeded(victory, count)), holdFor: victory.holdFor, timeLimit: victory.timeLimit };
}

import { SIDES } from "@whatifsim/sim";
import { SIDE_ROLE, sideLabel } from "../scenario/countries";
import type { Scenario } from "../scenario/types";

/** What a library row says about a scenario, beyond its name. */
export interface ScenarioSummary {
  /** "Attacker (Sample Country A) against Defender (Sample Country B)". */
  sides: string;
  /** "14 attacker units, 10 defender units · 2 objectives · 2 phases". */
  contents: string;
  /** "35.20° N 25.00° E", or "default area (central Crete)" if no target area is drawn. */
  area: string;
}

export function scenarioSummary(scenario: Pick<Scenario, "sides" | "units" | "objectives" | "phases" | "targetArea">): ScenarioSummary {
  const counts = SIDES.map((side) => {
    const n = scenario.units.filter((u) => u.side === side).reduce((sum, u) => sum + 1 + u.aboard.length, 0);
    return `${n} ${SIDE_ROLE[side].toLowerCase()} ${n === 1 ? "unit" : "units"}`;
  });
  const parts = [counts.join(", ")];
  if (scenario.objectives.length > 0) parts.push(plural(scenario.objectives.length, "objective"));
  if (scenario.phases.length > 0) parts.push(plural(scenario.phases.length, "phase"));
  const a = scenario.targetArea;
  return {
    sides: `${sideLabel("attacker", scenario.sides.attacker)} against ${sideLabel("defender", scenario.sides.defender)}`,
    contents: parts.join(" · "),
    area: a ? `${formatLat((a.south + a.north) / 2)} ${formatLon((a.west + a.east) / 2)}` : "default area (central Crete)",
  };
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

function formatLat(lat: number): string {
  return `${Math.abs(lat).toFixed(2)}° ${lat >= 0 ? "N" : "S"}`;
}

function formatLon(lon: number): string {
  return `${Math.abs(lon).toFixed(2)}° ${lon >= 0 ? "E" : "W"}`;
}

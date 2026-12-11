import type { Confidence } from "@whatifsim/data";
import { useMemo } from "react";
import { useScenario } from "../state/scenarioStore";
import { allRows, assumptionsFor, scenarioDataGeneric, unusedChanges, type AssumptionGroup, type AssumptionRow } from "./list";
import type { AssumptionRef } from "./overrides";

export const CONFIDENCES: readonly Confidence[] = ["high", "medium", "low", "unverified"];

/** A confidence level in words, capitalised: "High", "Unverified". */
export const CONFIDENCE_TEXT: Record<Confidence, string> = {
  high: "High",
  medium: "Medium",
  low: "Low",
  unverified: "Unverified",
};

export interface AssumptionsInView {
  groups: AssumptionGroup[];
  rows: AssumptionRow[];
  /** How many numbers the data is this sure of. */
  byConfidence: Record<Confidence, number>;
  changed: AssumptionRow[];
  /** Changes the scenario keeps for numbers its forces no longer use. */
  unused: AssumptionRef[];
  /** The forces and the sides' inventories are all generic placeholders, not real systems or countries. */
  allGeneric: boolean;
}

/** The numbers the scenario being edited uses, as the assumptions list shows them. */
export function useAssumptions(): AssumptionsInView {
  const scenario = useScenario();
  return useMemo(() => {
    const groups = assumptionsFor(scenario);
    const rows = allRows(groups);
    const byConfidence = { high: 0, medium: 0, low: 0, unverified: 0 } as Record<Confidence, number>;
    for (const r of rows) byConfidence[r.confidence] += 1;
    return {
      groups,
      rows,
      byConfidence,
      changed: rows.filter((r) => r.changed),
      unused: unusedChanges(scenario, groups),
      allGeneric: scenarioDataGeneric(scenario),
    };
  }, [scenario]);
}

/** "1,800", "0.05", "2.7": as the data gives it, with no more than four decimals. */
export function formatValue(v: number): string {
  return v.toLocaleString("en-US", { maximumFractionDigits: 4 });
}

/** "60 km/h", "0.5", "30 %". */
export function withUnit(v: number, unit: string): string {
  if (!unit) return formatValue(v);
  return unit === "%" ? `${formatValue(v)}%` : `${formatValue(v)} ${unit}`;
}

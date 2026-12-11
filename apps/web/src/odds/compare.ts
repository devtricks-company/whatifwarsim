import { SIDES } from "@whatifsim/sim";
import { describeAssumption } from "../assumptions/list";
import { baseValue, refKey, type Assumption } from "../assumptions/overrides";
import { withUnit } from "../assumptions/useAssumptions";
import { doctrineFor } from "../run/simRules";
import { countryName, SIDE_ROLE } from "../scenario/countries";
import type { Scenario } from "../scenario/types";
import { stableStringify } from "../state/libraryStore";
import type { PlayerSides, RunSummary } from "./batch";
import { wilson, type Interval } from "./stats";

/*
 * Two batches of odds side by side: the one kept for comparison and the
 * latest. How far apart the attacker's share of wins is and how sure that is,
 * run by run when both batches used the same random draws, and what differs
 * between the two scenarios.
 */

/** Runs of the two batches with the same number and seed (the same random draws), counted by who the attacker beat. */
export interface Pairs {
  pairs: number;
  /** The attacker won in both runs of the pair, only in the kept one, only in the latest one, or in neither. */
  both: number;
  onlyKept: number;
  onlyLatest: number;
  neither: number;
}

/** The two batches' runs paired up by number, or null if no run of one has a run with the same number and seed in the other. */
export function pairRuns(kept: readonly RunSummary[], latest: readonly RunSummary[]): Pairs | null {
  const byIndex = new Map(kept.map((r) => [r.index, r]));
  const p: Pairs = { pairs: 0, both: 0, onlyKept: 0, onlyLatest: 0, neither: 0 };
  for (const b of latest) {
    const a = byIndex.get(b.index);
    if (!a || a.seed !== b.seed) continue;
    const wa = a.outcome.winner === "attacker";
    const wb = b.outcome.winner === "attacker";
    p.pairs += 1;
    if (wa && wb) p.both += 1;
    else if (wa) p.onlyKept += 1;
    else if (wb) p.onlyLatest += 1;
    else p.neither += 1;
  }
  return p.pairs > 0 ? p : null;
}

export interface Difference extends Interval {
  /** The latest share minus the kept one. */
  diff: number;
}

/**
 * The difference between two shares (`latest` minus `kept`, as k wins of n
 * runs each) with its 95% range: Newcombe's hybrid score interval, built from
 * each share's Wilson interval. With `phi` (the correlation of the two
 * outcomes over paired runs) it is his interval for paired shares; 0 for
 * independent batches. It stays within −1 to 1 and is honest near 0% and 100%.
 */
export function shareDifference(kept: { k: number; n: number }, latest: { k: number; n: number }, phi = 0): Difference {
  const p1 = kept.k / kept.n;
  const p2 = latest.k / latest.n;
  const a = wilson(kept.k, kept.n);
  const b = wilson(latest.k, latest.n);
  const diff = p2 - p1;
  const below = Math.sqrt(Math.max(0, (p2 - b.low) ** 2 - 2 * phi * (p2 - b.low) * (a.high - p1) + (a.high - p1) ** 2));
  const above = Math.sqrt(Math.max(0, (b.high - p2) ** 2 - 2 * phi * (b.high - p2) * (p1 - a.low) + (p1 - a.low) ** 2));
  return { diff, low: Math.max(-1, diff - below), high: Math.min(1, diff + above) };
}

/** The correlation of the attacker winning in the two runs of a pair, over the pairs (0 when either never or always won). */
export function pairCorrelation(p: Pairs): number {
  const { both: a, onlyKept: b, onlyLatest: c, neither: d } = p;
  const denominator = Math.sqrt((a + b) * (c + d) * (a + c) * (b + d));
  return denominator > 0 ? (a * d - b * c) / denominator : 0;
}

/**
 * The difference in the attacker's share of wins between the batches: run by
 * run over the runs both played, when every run of the smaller batch has its
 * pair (same number, same seed) in the other; else as independent batches.
 */
export function compareShares(kept: readonly RunSummary[], latest: readonly RunSummary[]): Difference & { pairs: Pairs | null } {
  const pairs = pairRuns(kept, latest);
  if (pairs && pairs.pairs === Math.min(kept.length, latest.length)) {
    const n = pairs.pairs;
    return {
      ...shareDifference({ k: pairs.both + pairs.onlyKept, n }, { k: pairs.both + pairs.onlyLatest, n }, pairCorrelation(pairs)),
      pairs,
    };
  }
  const wins = (runs: readonly RunSummary[]) => runs.filter((r) => r.outcome.winner === "attacker").length;
  return { ...shareDifference({ k: wins(kept), n: kept.length }, { k: wins(latest), n: latest.length }), pairs: null };
}

/** How a batch was played and from what: enough to say what differs between two. */
export interface BatchSetup {
  scenario: Scenario;
  players: PlayerSides;
  /** The baked grid: the same object when the terrain is the same. */
  grid: unknown;
}

const PLAYERS_LABEL: Record<PlayerSides, string> = { planThenComputer: "Plan, then the computer", planOnly: "Plan only" };

/** "0.8 (data: 0.5)": a number as a scenario runs with it. */
function asRun(a: Assumption | undefined, ref: Assumption): string {
  const c = describeAssumption(ref);
  const value = a ? a.value : baseValue(ref);
  return value === undefined ? "?" : `${withUnit(value, c.unit)}${a ? "" : " (the data's)"}`;
}

/** What differs between the scenario of the kept batch and of the latest, in words; empty when nothing does. */
export function whatDiffers(kept: BatchSetup, latest: BatchSetup): string[] {
  const out: string[] = [];
  const a = kept.scenario;
  const b = latest.scenario;
  const same = (x: unknown, y: unknown) => stableStringify(x) === stableStringify(y);

  if (kept.players !== latest.players) out.push(`How your sides are played: "${PLAYERS_LABEL[kept.players]}", now "${PLAYERS_LABEL[latest.players]}"`);
  for (const side of SIDES) {
    const [x, y] = [a.sides[side], b.sides[side]];
    const role = SIDE_ROLE[side];
    if (x.country !== y.country) out.push(`${role}'s country: ${x.country ? countryName(x.country) : "none"}, now ${y.country ? countryName(y.country) : "none"}`);
    if (x.controller !== y.controller) out.push(`${role} played by ${x.controller === "computer" ? "the computer" : "you"}, now by ${y.controller === "computer" ? "the computer" : "you"}`);
    if (doctrineFor(side, x.doctrine).id !== doctrineFor(side, y.doctrine).id) {
      out.push(`${role}'s doctrine: ${doctrineFor(side, x.doctrine).name}, now ${doctrineFor(side, y.doctrine).name}`);
    }
  }

  const unitsA = new Map(a.units.map((u) => [u.id, u]));
  const unitsB = new Map(b.units.map((u) => [u.id, u]));
  const added = b.units.filter((u) => !unitsA.has(u.id)).length;
  const removed = a.units.filter((u) => !unitsB.has(u.id)).length;
  let changed = 0;
  let orders = 0;
  for (const u of b.units) {
    const was = unitsA.get(u.id);
    if (!was) continue;
    const { orders: o1, ...rest1 } = was;
    const { orders: o2, ...rest2 } = u;
    if (!same(rest1, rest2)) changed += 1;
    if (!same(o1, o2)) orders += 1;
  }
  const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
  const forces = [added > 0 && `${count(added, "unit")} added`, removed > 0 && `${count(removed, "unit")} removed`, changed > 0 && `${count(changed, "unit")} moved or changed`].filter(Boolean);
  if (forces.length > 0) out.push(`Forces: ${forces.join(", ")}`);
  if (orders > 0) out.push(`Opening orders of ${count(orders, "unit")}`);
  if (!same(a.phases, b.phases)) out.push("Phases");
  if (!same(a.airbases, b.airbases)) out.push("Airbases");
  if (!same(a.objectives, b.objectives)) out.push("Objectives");
  if (!same(a.victory, b.victory)) out.push("How the run is decided");
  if (!same(a.targetArea, b.targetArea) || a.marginKm !== b.marginKm) out.push("The theater");
  else if (kept.grid !== latest.grid) out.push("The baked terrain");
  if (!same(a.zones, b.zones)) out.push("Deploy zones");
  if (a.seed !== b.seed) out.push("The seed: every run had other random draws");

  const before = new Map(a.assumptions.map((x) => [refKey(x), x]));
  const after = new Map(b.assumptions.map((x) => [refKey(x), x]));
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const x = before.get(key);
    const y = after.get(key);
    if (x && y && x.value === y.value) continue;
    const ref = (y ?? x)!;
    const c = describeAssumption(ref);
    out.push(`${c.record}: ${c.label.charAt(0).toLowerCase()}${c.label.slice(1)}, ${asRun(x, ref)}, now ${asRun(y, ref)}`);
  }
  return out;
}

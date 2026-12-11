import type { SideId } from "@whatifsim/sim";
import type { Domain } from "../report/record";
import { timeStep } from "../report/view";
import type { RunSummary } from "./batch";

/*
 * What a batch of runs adds up to: how often each side won and how sure that
 * is, when the attacker won, and how many platforms each side lost.
 */

export interface Interval {
  low: number;
  high: number;
}

/**
 * The 95% Wilson score interval for a share of `k` out of `n`: where the true
 * share (of this model, over endless runs) lies, given these runs. Unlike
 * share ± 2 standard errors, it stays within 0–1 and is honest for 0 or all.
 */
export function wilson(k: number, n: number, z = 1.96): Interval {
  if (n === 0) return { low: 0, high: 1 };
  const p = k / n;
  const z2 = z * z;
  const centre = (p + z2 / (2 * n)) / (1 + z2 / n);
  const half = (z / (1 + z2 / n)) * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n));
  return { low: Math.max(0, centre - half), high: Math.min(1, centre + half) };
}

/** The `q` quantile (0–1) of sorted values, interpolating between the two nearest (Hyndman and Fan type 7, as spreadsheets do). */
export function quantile(sorted: readonly number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.ceil(at);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

/** How a figure was spread over the runs: the least, the most, the median, and the middle 80% (10th to 90th percentile). */
export interface Spread {
  min: number;
  p10: number;
  median: number;
  p90: number;
  max: number;
}

export function spread(values: readonly number[]): Spread {
  const sorted = [...values].sort((a, b) => a - b);
  return { min: sorted[0] ?? 0, p10: quantile(sorted, 0.1), median: quantile(sorted, 0.5), p90: quantile(sorted, 0.9), max: sorted.at(-1) ?? 0 };
}

/** A platform type's losses over the runs. */
export interface TypeSpread {
  platform: string;
  name: string;
  domain: Domain;
  /** The most the side had in the theater in any run. */
  brought: number;
  lost: Spread;
}

export interface OddsSummary {
  runs: number;
  wins: Record<SideId, number>;
  /** The attacker's share of wins, and its 95% range. */
  attackerShare: number;
  attackerRange: Interval;
  /** When the attacker won, in the runs it won, seconds since H-hour (sorted); its spread, null if it never won. */
  winTimes: number[];
  winTime: Spread | null;
  /** Platforms each side lost in a run, and the most it had in the theater in any run. */
  lost: Record<SideId, Spread>;
  brought: Record<SideId, number>;
  byType: Record<SideId, TypeSpread[]>;
}

const DOMAIN_ORDER: Record<Domain, number> = { land: 0, air: 1, sea: 2 };

const sum = (tally: Record<string, number> | undefined) => Object.values(tally ?? {}).reduce((a, b) => a + b, 0);

/** What the runs add up to; null with no runs. */
export function summarize(runs: readonly RunSummary[]): OddsSummary | null {
  if (runs.length === 0) return null;
  const wins = { attacker: 0, defender: 0 };
  for (const r of runs) wins[r.outcome.winner]++;
  const winTimes = runs
    .filter((r) => r.outcome.winner === "attacker")
    .map((r) => r.outcome.time)
    .sort((a, b) => a - b);
  const platforms = Object.assign({}, ...runs.map((r) => r.platforms)) as RunSummary["platforms"];
  const perSide = <T,>(f: (side: SideId) => T) => ({ attacker: f("attacker"), defender: f("defender") });
  return {
    runs: runs.length,
    wins,
    attackerShare: wins.attacker / runs.length,
    attackerRange: wilson(wins.attacker, runs.length),
    winTimes,
    winTime: winTimes.length > 0 ? spread(winTimes) : null,
    lost: perSide((side) => spread(runs.map((r) => sum(r.lost[side])))),
    brought: perSide((side) => Math.max(...runs.map((r) => sum(r.brought[side])))),
    byType: perSide((side) => {
      const ids = new Set(runs.flatMap((r) => [...Object.keys(r.brought[side]), ...Object.keys(r.lost[side])]));
      return [...ids]
        .map((platform) => ({
          platform,
          name: platforms[platform]?.name ?? platform,
          domain: platforms[platform]?.domain ?? ("land" as Domain),
          brought: Math.max(...runs.map((r) => r.brought[side][platform] ?? 0)),
          lost: spread(runs.map((r) => r.lost[side][platform] ?? 0)),
        }))
        .sort((a, b) => DOMAIN_ORDER[a.domain] - DOMAIN_ORDER[b.domain] || b.lost.median - a.lost.median || a.name.localeCompare(b.name));
    }),
  };
}

/** A histogram bar: the runs whose outcome came in [from, to). */
export interface Bin {
  from: number;
  to: number;
  count: number;
}

/**
 * Times (seconds) counted into bins a round step wide (see `timeStep`), at
 * most about `maxBins` of them, from the step before the first time to the
 * step after the last; empty bins in between are kept, so the gaps show.
 */
export function timeBins(times: readonly number[], maxBins: number): Bin[] {
  if (times.length === 0) return [];
  const first = Math.min(...times);
  const last = Math.max(...times);
  const step = timeStep(Math.max(last - first, 60), maxBins - 1);
  const start = Math.floor(first / step) * step;
  const count = Math.floor((last - start) / step) + 1;
  const bins: Bin[] = Array.from({ length: count }, (_, i) => ({ from: start + i * step, to: start + (i + 1) * step, count: 0 }));
  for (const t of times) bins[Math.min(count - 1, Math.floor((t - start) / step))]!.count++;
  return bins;
}

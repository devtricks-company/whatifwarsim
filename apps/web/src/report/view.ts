import type { Command, SideId, SimEvent } from "@whatifsim/sim";
import type { ControlSpan, Domain, LossPoint, RunRecord } from "./record";

/*
 * What the after-action report shows, worked out from a run's record: plain
 * functions, so the charts only draw.
 */

/** A platform type in a side's losses: how many it had in the theater, and lost. */
export interface LossRow {
  platform: string;
  name: string;
  domain: Domain;
  brought: number;
  lost: number;
}

const DOMAIN_ORDER: Record<Domain, number> = { land: 0, air: 1, sea: 2 };
export const DOMAIN_LABEL: Record<Domain, string> = { land: "Land", air: "Air", sea: "Sea" };

/** Every platform type the side had or lost: land, then air, then sea; within each, most lost first, then by name. */
export function lossRows(record: Pick<RunRecord, "platforms" | "brought" | "lost">, side: SideId): LossRow[] {
  const ids = new Set([...Object.keys(record.brought[side]), ...Object.keys(record.lost[side])]);
  return [...ids]
    .map((platform) => {
      const p = record.platforms[platform];
      return { platform, name: p?.name ?? platform, domain: p?.domain ?? "land", brought: record.brought[side][platform] ?? 0, lost: record.lost[side][platform] ?? 0 };
    })
    .sort((a, b) => DOMAIN_ORDER[a.domain] - DOMAIN_ORDER[b.domain] || b.lost - a.lost || a.name.localeCompare(b.name));
}

/** When span `i` ends: when the next begins, or `end` for the last. */
export function spanEnd(spans: readonly ControlSpan[], i: number, end: number): number {
  return spans[i + 1]?.from ?? end;
}

/** Platforms each side had lost by `time`. */
export function lossesAt(series: readonly LossPoint[], time: number): Record<SideId, number> {
  let at = series[0]?.lost ?? { attacker: 0, defender: 0 };
  for (const p of series) {
    if (p.time > time) break;
    at = p.lost;
  }
  return at;
}

/** Steps for a time axis, seconds: round times a reader expects to see. */
const TIME_STEPS = [60, 300, 600, 900, 1800, 3600, 2 * 3600, 3 * 3600, 6 * 3600, 12 * 3600, 24 * 3600, 48 * 3600];

/** The smallest round step that cuts `span` seconds into at most `count` parts. */
export function timeStep(span: number, count: number): number {
  return TIME_STEPS.find((s) => span / s <= Math.max(1, count)) ?? TIME_STEPS.at(-1)!;
}

/** Times for the ticks of an axis from H-hour to `end`: at most `max` of them, a round step apart, H-hour first. */
export function timeTicks(end: number, max: number): number[] {
  const step = timeStep(end, max - 1);
  const ticks: number[] = [];
  for (let t = 0; t <= end + 1e-9; t += step) ticks.push(t);
  return ticks;
}

/** Ticks for a count axis from 0 to at least `max`: whole numbers 1, 2 or 5 times a power of ten apart, about `count` of them. */
export function countTicks(max: number, count = 4): number[] {
  if (max <= 0) return [0, 1];
  const rough = max / count;
  const power = 10 ** Math.floor(Math.log10(rough));
  // Never less than 1 apart: counts are whole, and rounding a finer step would repeat ticks.
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * power).find((s) => s >= rough)!);
  const top = Math.max(step, Math.ceil(max / step) * step);
  const ticks: number[] = [];
  for (let v = 0; v <= top + 1e-9; v += step) ticks.push(Math.round(v));
  return ticks;
}

/** The groups the timeline can show. */
export type EventGroup = "control" | "plans" | "losses" | "arrivals";

export const EVENT_GROUPS: readonly { id: EventGroup; label: string }[] = [
  { id: "control", label: "Objectives and outcome" },
  { id: "plans", label: "Phases and handovers" },
  { id: "losses", label: "Units broken or destroyed" },
  { id: "arrivals", label: "Arrivals and landings" },
];

export function eventGroup(e: SimEvent): EventGroup {
  switch (e.type) {
    case "objectiveTaken":
    case "objectiveContested":
    case "outcome":
      return "control";
    case "unitDestroyed":
    case "unitBroken":
    case "mineStrike":
      return "losses";
    case "arrived":
    case "unitLanded":
      return "arrivals";
    default:
      // Phases, and sides handed to the computer or taken back.
      return "plans";
  }
}

/** The side an event is about (whose unit, phase or win), or null for both (an objective contested). */
export function eventSide(e: SimEvent, units: RunRecord["units"]): SideId | null {
  const p = e.payload ?? {};
  switch (e.type) {
    case "objectiveContested":
      return null;
    case "objectiveTaken":
    case "phaseStarted":
    case "phaseEnded":
      return p.side === "attacker" || p.side === "defender" ? p.side : null;
    case "outcome":
      return p.winner === "attacker" || p.winner === "defender" ? p.winner : null;
    case "command":
      return (p.command as Command | undefined)?.kind === "setAi" ? (p.command as Extract<Command, { kind: "setAi" }>).side : null;
    default:
      return units[String(p.unit)]?.side ?? null;
  }
}

/** How many objectives the attacker holds at the end of the record. */
export function heldAtEnd(record: Pick<RunRecord, "objectives">): number {
  return record.objectives.filter((o) => o.spans.at(-1)?.holder === "attacker").length;
}

/** "27%"; "<1%" for a share above 0 that would round to 0. */
export function percent(share: number): string {
  if (share > 0 && share < 0.005) return "<1%";
  return `${Math.round(share * 100)}%`;
}

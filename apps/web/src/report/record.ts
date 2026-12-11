import { isShip, SIDES, type Command, type Outcome, type SideId, type SimEvent, type UnitState, type VictoryRules, type WorldState } from "@whatifsim/sim";

/*
 * What a run's after-action report is made from, recorded as the run goes:
 * the record of one run, built by watching its world after every tick. Pure
 * data (it survives structured clone and JSON) and deterministic: the same
 * run gives the same record, whatever the speed it was played at, so many
 * runs of a plan can be recorded alike and compared.
 */

/** A unit of the run, by id: what the report needs to name it. */
export interface RecordedUnit {
  side: SideId;
  name: string;
  /** An aircraft unit. */
  flight: boolean;
}

/** Where a platform fights: on land (fixed installations too), in the air, or at sea. */
export type Domain = "land" | "air" | "sea";

/** A platform type of the run, by platform id. */
export interface RecordedPlatform {
  name: string;
  domain: Domain;
}

/** Who held an objective from `from` (seconds since H-hour) until the next span begins, or the record ends. */
export interface ControlSpan {
  from: number;
  holder: SideId;
  /** Both sides had land units inside it (it stays with its holder). */
  contested: boolean;
}

export interface ObjectiveRecord {
  id: string;
  name: string;
  /** In time order; the first starts at H-hour. */
  spans: ControlSpan[];
}

/** Platforms each side had lost by `time`, counting from H-hour. */
export interface LossPoint {
  time: number;
  lost: Record<SideId, number>;
}

/** The kinds of event the report's timeline keeps (the rest, contacts and fire, are too many to read). */
export const KEY_EVENTS: ReadonlySet<string> = new Set([
  "outcome",
  "objectiveTaken",
  "objectiveContested",
  "phaseStarted",
  "phaseEnded",
  "unitDestroyed",
  "unitBroken",
  "arrived",
  "unitLanded",
  "mineStrike",
]);

export interface RunRecord {
  /** Simulated seconds since H-hour the record reaches. */
  time: number;
  tickSeconds: number;
  /** Every unit of the run, by id, those aboard and those arriving later included. */
  units: Record<string, RecordedUnit>;
  /** Every platform type of the run, by platform id. */
  platforms: Record<string, RecordedPlatform>;
  /** Platforms each side has had in the theater: in place at H-hour (aboard too), and those that have arrived since; by platform id. */
  brought: Record<SideId, Record<string, number>>;
  /** Platforms each side has lost, by platform id. */
  lost: Record<SideId, Record<string, number>>;
  /** Platforms lost, both sides, each time it changed; starts at H-hour with none. */
  lossSeries: LossPoint[];
  /** Who held each objective, and when. */
  objectives: ObjectiveRecord[];
  /** Key events (`KEY_EVENTS`, and sides handed to or taken back from the computer), oldest first. */
  events: SimEvent[];
  /** How the run is decided; null: it never is (no objectives). */
  victory: VictoryRules | null;
  /** How it was decided, once it is. */
  outcome: Outcome | null;
}

export interface Recorder {
  /** Take in what happened since the last call: its events, and (if the clock moved) who holds each objective. Call after every tick. */
  observe(world: WorldState): void;
  /** The record so far (the recorder's own object: copy it to keep it as it is). */
  readonly record: RunRecord;
}

/** Start recording a run from its world at H-hour, before its first tick. */
export function startRecording(world: WorldState): Recorder {
  const record: RunRecord = {
    time: world.time,
    tickSeconds: world.tickSeconds,
    units: {},
    platforms: {},
    brought: { attacker: {}, defender: {} },
    lost: { attacker: {}, defender: {} },
    lossSeries: [{ time: world.time, lost: { attacker: 0, defender: 0 } }],
    objectives: world.objectives.map((o) => ({ id: o.id, name: o.name, spans: [{ from: world.time, holder: o.holder, contested: o.contested }] })),
    events: [],
    victory: world.victory ? { ...world.victory.rules } : null,
    outcome: null,
  };
  for (const u of world.units) learn(record, u, true);
  for (const r of world.reinforcements) learn(record, r.unit, false);

  let eventCursor = 0;
  let lastTick = world.tick;

  return {
    record,
    observe(w) {
      for (; eventCursor < w.events.length; eventCursor++) take(record, w, w.events[eventCursor]!);
      if (w.tick !== lastTick) {
        // The tick just run: its changes carry its start time, as its events do.
        const at = w.time - w.tickSeconds;
        for (const o of w.objectives) {
          const r = record.objectives.find((x) => x.id === o.id);
          const last = r?.spans.at(-1);
          if (r && (!last || last.holder !== o.holder || last.contested !== o.contested)) r.spans.push({ from: at, holder: o.holder, contested: o.contested });
        }
        lastTick = w.tick;
      }
      record.time = w.time;
      record.outcome = w.victory?.outcome ? { ...w.victory.outcome } : null;
    },
  };
}

/** Know a unit (and those aboard it); `inTheater`: count its platforms as brought. */
function learn(record: RunRecord, u: UnitState, inTheater: boolean): void {
  record.units[u.id] = { side: u.side, name: u.name, flight: u.flight !== null };
  const domain: Domain = u.flight ? "air" : isShip(u) ? "sea" : "land";
  for (const e of u.elements) {
    record.platforms[e.platform] ??= { name: e.name, domain };
    if (inTheater) add(record.brought[u.side], e.platform, e.initial);
  }
  for (const a of u.embarked) learn(record, a, inTheater);
}

function take(record: RunRecord, world: WorldState, e: SimEvent): void {
  const p = e.payload ?? {};
  if (e.type === "losses") {
    const side = record.units[String(p.unit)]?.side;
    if (!side) return;
    let total = 0;
    for (const [platform, n] of Object.entries(p.lost as Record<string, number>)) {
      add(record.lost[side], platform, n);
      total += n;
    }
    const last = record.lossSeries.at(-1)!;
    const point = last.time === e.time ? last : { time: e.time, lost: { ...last.lost } };
    point.lost[side] += total;
    if (point !== last) record.lossSeries.push(point);
    return;
  }
  if (e.type === "arrived") {
    const unit = findUnit(world.units, String(p.unit));
    if (unit) learn(record, unit, true);
  }
  if (KEY_EVENTS.has(e.type) || isHandover(e)) record.events.push(e);
}

/** A side handed to the computer or taken back by the player. */
function isHandover(e: SimEvent): boolean {
  return e.type === "command" && (e.payload?.command as Command | undefined)?.kind === "setAi";
}

function findUnit(units: readonly UnitState[], id: string): UnitState | undefined {
  for (const u of units) {
    if (u.id === id) return u;
    const aboard = findUnit(u.embarked, id);
    if (aboard) return aboard;
  }
  return undefined;
}

function add(tally: Record<string, number>, platform: string, n: number): void {
  tally[platform] = (tally[platform] ?? 0) + n;
}

/** Total of a tally. */
export function total(tally: Record<string, number>): number {
  let sum = 0;
  for (const n of Object.values(tally)) sum += n;
  return sum;
}

/** Platforms each side has lost, as a share of those it has had in the theater (0 for none). */
export function lossShare(record: Pick<RunRecord, "brought" | "lost">): Record<SideId, number> {
  const share = { attacker: 0, defender: 0 };
  for (const side of SIDES) {
    const brought = total(record.brought[side]);
    share[side] = brought > 0 ? total(record.lost[side]) / brought : 0;
  }
  return share;
}

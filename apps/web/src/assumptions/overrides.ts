import { AiDoctrine, AirModel, CombatModel, DetectionModel, MobilityProfile, NavalModel, Platform, Sensor, SupplyModel, Weapon } from "@whatifsim/data";
import { BASE_RULES, DATA_RECORDS, rulesFromRecords, type DataRecords, type RuleSet } from "../run/simRules";
import { fieldInWords, fieldLabel } from "./labels";

/*
 * A scenario's assumptions: numbers from the data it changes for itself. Each
 * one names a sourced number in a record (its value, confidence and source
 * live in the data package) and the value to run with instead. They are
 * applied to the records as they come, and the engine's rules are built from
 * the result, so a changed number goes through the same schema checks and
 * conversions as the data's own.
 */

/** The kinds of record a scenario's forces take numbers from. */
export const RECORD_KINDS = ["platform", "weapon", "sensor", "mobility", "detection", "combat", "air", "naval", "supply", "doctrine"] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];

/** A sourced number in the data: a record's field, or one entry (`key`) of a field that is a table (kill chance by target class, march rate by ground). */
export interface AssumptionRef {
  kind: RecordKind;
  /** The record's id. */
  id: string;
  field: string;
  key?: string;
}

/** A number the scenario runs with instead of the data's. */
export interface Assumption extends AssumptionRef {
  value: number;
}

const COLLECTION: Record<RecordKind, keyof DataRecords> = {
  platform: "platforms",
  weapon: "weapons",
  sensor: "sensors",
  mobility: "mobility",
  detection: "detection",
  combat: "combat",
  air: "air",
  naval: "naval",
  supply: "supply",
  doctrine: "ai",
};

interface Issue {
  code: string;
  message: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  inclusive?: boolean;
}

/** Each kind's record schema, as far as checking one record goes. */
const SCHEMA: Record<RecordKind, { safeParse: (v: unknown) => { success: boolean; error?: { issues: readonly Issue[] } } }> = {
  platform: Platform,
  weapon: Weapon,
  sensor: Sensor,
  mobility: MobilityProfile,
  detection: DetectionModel,
  combat: CombatModel,
  air: AirModel,
  naval: NavalModel,
  supply: SupplyModel,
  doctrine: AiDoctrine,
};

/** Numbers a scenario cannot change, and why. */
export const LOCKED: Partial<Record<RecordKind, Record<string, string>>> = {
  platform: {
    weightT: "The Editor checks what fits aboard landing ships and helicopters with this number, so it stays as the data has it.",
    liftCapacityT: "The Editor checks what fits aboard with this number, so it stays as the data has it.",
  },
};

export function lockedReason(ref: AssumptionRef, records: DataRecords = DATA_RECORDS): string | null {
  const locked = LOCKED[ref.kind]?.[ref.field];
  if (locked) return locked;
  if (ref.kind === "platform" && ref.field === "maxSpeedKph") {
    const record = recordsOf(records, "platform").find((r) => r.id === ref.id);
    if (record && record.domain === "land" && record.mobility === undefined) return "A fixed site: it never moves, so its top speed stays 0.";
  }
  return null;
}

/** "platform/generic-mbt/maxSpeedKph", "weapon/generic-atgm/pk/heavy-armor": one key per number. */
export function refKey(ref: AssumptionRef): string {
  return `${ref.kind}/${ref.id}/${ref.field}${ref.key ? `/${ref.key}` : ""}`;
}

export function sameRef(a: AssumptionRef, b: AssumptionRef): boolean {
  return refKey(a) === refKey(b);
}

/** A sourced number as records hold it. */
export interface SourcedValue {
  value: number;
  confidence: string;
  source?: unknown;
}

export function isSourced(v: unknown): v is SourcedValue {
  return typeof v === "object" && v !== null && typeof (v as SourcedValue).value === "number" && typeof (v as SourcedValue).confidence === "string";
}

type RawRecord = Record<string, unknown> & { id: string };

function recordsOf(records: DataRecords, kind: RecordKind): RawRecord[] {
  return records[COLLECTION[kind]] as RawRecord[];
}

/** The sourced number a reference names in a record, if it has one. */
export function sourcedIn(record: Record<string, unknown>, ref: Pick<AssumptionRef, "field" | "key">): SourcedValue | undefined {
  const at = record[ref.field];
  const v = ref.key === undefined ? at : typeof at === "object" && at !== null ? (at as Record<string, unknown>)[ref.key] : undefined;
  return isSourced(v) ? v : undefined;
}

/** The data's own value of a number; undefined if the data has no such number. */
export function baseValue(ref: AssumptionRef, records: DataRecords = DATA_RECORDS): number | undefined {
  const record = recordsOf(records, ref.kind).find((r) => r.id === ref.id);
  return record ? sourcedIn(record, ref)?.value : undefined;
}

/** A record with one number changed (a copy; the record itself is left as it is). */
function withValue(record: RawRecord, a: Assumption): RawRecord {
  const copy = structuredClone(record);
  const target = sourcedIn(copy, a)!;
  target.value = a.value;
  return copy;
}

/** The records with the assumptions applied (copies of the records they change; the rest shared). Throws if one names a number the data does not have. */
export function withAssumptions(records: DataRecords, assumptions: readonly Assumption[]): DataRecords {
  const out: Record<string, unknown> = { ...records };
  for (const a of assumptions) {
    const collection = COLLECTION[a.kind];
    const list = [...(out[collection] as RawRecord[])];
    const i = list.findIndex((r) => r.id === a.id);
    if (i < 0 || !sourcedIn(list[i]!, a)) throw new Error(`The data has no number ${refKey(a)}.`);
    list[i] = withValue(list[i]!, a);
    out[collection] = list;
  }
  return out as unknown as DataRecords;
}

function issueText(kind: RecordKind, issue: Issue, record: Record<string, unknown>): string {
  const n = (v: number | bigint | undefined) => Number(v).toLocaleString("en-US");
  // "cruiseSpeedKph must be ≤ maxSpeedKph": both numbers named, with their values.
  const compared = /^([a-z][A-Za-z]*) must be ([≤≥]) ([a-z][A-Za-z]*)$/.exec(issue.message);
  if (compared) {
    const [, a, op, b] = compared as unknown as [string, string, string, string];
    const valueOf = (field: string) => {
      const v = sourcedIn(record, { field });
      return v ? ` (${n(v.value)}${fieldLabel(kind, field).unit ? ` ${fieldLabel(kind, field).unit}` : ""})` : "";
    };
    const first = fieldInWords(kind, a);
    return `${first.charAt(0).toUpperCase()}${first.slice(1)}${valueOf(a)} must be ${op === "≤" ? "at most" : "at least"} the ${fieldInWords(kind, b)}${valueOf(b)}.`;
  }
  if (issue.code === "too_small") return issue.inclusive ? `It must be at least ${n(issue.minimum)}.` : `It must be more than ${n(issue.minimum)}.`;
  if (issue.code === "too_big") return issue.inclusive ? `It must be at most ${n(issue.maximum)}.` : `It must be less than ${n(issue.maximum)}.`;
  // A schema's own message names fields as the data does ("cruiseSpeedKph must be ≤ maxSpeedKph"): put them in words.
  const text = issue.message.replace(/\b[a-z]+(?:[A-Z][a-z]*)+\b/g, (name) => fieldInWords(kind, name));
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}${text.endsWith(".") ? "" : "."}`;
}

/** Why the scenario cannot run with this number, or null if it can. */
export function assumptionProblem(a: Assumption, records: DataRecords = DATA_RECORDS): string | null {
  if (!Number.isFinite(a.value)) return "Enter a number.";
  const locked = lockedReason(a, records);
  if (locked) return locked;
  const record = recordsOf(records, a.kind).find((r) => r.id === a.id);
  if (!record || !sourcedIn(record, a)) return `The data has no number ${refKey(a)}.`;
  const changed = withValue(record, a);
  const checked = SCHEMA[a.kind].safeParse(changed);
  if (checked.success) return null;
  return issueText(a.kind, checked.error!.issues[0]!, changed);
}

const cache = new Map<string, RuleSet>();

/** The rules a scenario runs by: the bundled ones, with its assumptions applied (cached by the assumptions). */
export function rulesFor(assumptions: readonly Assumption[]): RuleSet {
  if (assumptions.length === 0) return BASE_RULES;
  const key = JSON.stringify(assumptions.map((a) => [refKey(a), a.value]).sort());
  let rules = cache.get(key);
  if (!rules) {
    rules = rulesFromRecords(withAssumptions(DATA_RECORDS, assumptions));
    if (cache.size >= 8) cache.delete(cache.keys().next().value!);
    cache.set(key, rules);
  }
  return rules;
}

/** The assumptions with one set (replacing any for the same number), or removed when it is back to the data's value. */
export function withAssumption(assumptions: readonly Assumption[], a: Assumption): Assumption[] {
  const rest = assumptions.filter((x) => !sameRef(x, a));
  return baseValue(a) === a.value ? rest : [...rest, a];
}

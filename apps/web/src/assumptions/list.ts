import {
  AiDoctrine,
  AirModel,
  CombatModel,
  DetectionModel,
  MobilityProfile,
  NavalModel,
  Platform,
  Sensor,
  SupplyModel,
  Weapon,
  type Confidence,
  type Source,
} from "@whatifsim/data";
import { SIDES } from "@whatifsim/sim";
import { DATA_RECORDS, doctrineFor, STANDARD_RECORD, unitTemplate } from "../run/simRules";
import type { Scenario } from "../scenario/types";
import { entryLabel, fieldLabel } from "./labels";
import { inventoryOf, platformsInUse } from "../scenario/inventory";
import { baseValue, isSourced, lockedReason, refKey, sameRef, type Assumption, type AssumptionRef, type RecordKind } from "./overrides";

/*
 * Every number a scenario's forces use in a run, as the assumptions list
 * shows them: grouped by kind of record, each with the data's value, the
 * value the scenario runs with, how sure the data is of it and where it
 * comes from.
 */

/** One number. */
export interface AssumptionRow {
  ref: AssumptionRef;
  /** `refKey(ref)`: unique in the list. */
  key: string;
  label: string;
  unit: string;
  /** The data's value, and the value the scenario runs with (the same unless it changes it). */
  base: number;
  value: number;
  changed: boolean;
  confidence: Confidence;
  /** Its own source, if the data gives one; otherwise its record's sources apply. */
  source: Source | null;
  /** Why the scenario cannot change it, or null. */
  locked: string | null;
}

/** A record: a platform, a weapon, a model. */
export interface AssumptionRecord {
  kind: RecordKind;
  id: string;
  name: string;
  confidence: Confidence;
  review: "draft" | "reviewed";
  /** A placeholder that describes no specific real system. */
  generic: boolean;
  sources: Source[];
  notes: string | null;
  /** What in the scenario uses it: "Attacker tank company", "Generic main battle tank". */
  usedBy: string[];
  rows: AssumptionRow[];
}

export type GroupId = "platforms" | "weapons" | "sensors" | "mobility" | "detection" | "combat" | "air" | "naval" | "supply" | "doctrines";

export interface AssumptionGroup {
  id: GroupId;
  label: string;
  about: string;
  records: AssumptionRecord[];
}

/** The records, checked and typed (with the schemas' defaults filled in). */
const DATA = {
  platform: Platform.array().parse(DATA_RECORDS.platforms),
  weapon: Weapon.array().parse(DATA_RECORDS.weapons),
  sensor: Sensor.array().parse(DATA_RECORDS.sensors),
  mobility: MobilityProfile.array().parse(DATA_RECORDS.mobility),
  detection: DetectionModel.array().parse(DATA_RECORDS.detection),
  combat: CombatModel.array().parse(DATA_RECORDS.combat),
  air: AirModel.array().parse(DATA_RECORDS.air),
  naval: NavalModel.array().parse(DATA_RECORDS.naval),
  supply: SupplyModel.array().parse(DATA_RECORDS.supply),
  doctrine: AiDoctrine.array().parse(DATA_RECORDS.ai),
};

interface AnyRecord {
  id: string;
  name: string;
  confidence: Confidence;
  review: "draft" | "reviewed";
  generic?: boolean;
  sources: Source[];
  notes?: string;
}

const GROUPS: readonly { id: GroupId; kind: RecordKind; label: string; about: string }[] = [
  { id: "platforms", kind: "platform", label: "Platforms", about: "The platforms in the scenario's units and aboard them: how fast and how far they go, and what they carry." },
  { id: "weapons", kind: "weapon", label: "Weapons", about: "What those platforms fire: ranges, rate of fire, and the chance one shot kills each kind of target." },
  { id: "sensors", kind: "sensor", label: "Sensors", about: "What the platforms see with, and how far." },
  { id: "mobility", kind: "mobility", label: "March rates", about: "How fast whole units move on roads and across each kind of ground (each unit is also held to its top speed)." },
  { id: "detection", kind: "detection", label: "Detection", about: "How units spot each other: the rules behind the fog of war." },
  { id: "combat", kind: "combat", label: "Combat", about: "How fire is resolved: aimed shots, kill chances, cover and suppression." },
  { id: "air", kind: "air", label: "Air operations", about: "How flights are flown: altitude, fuel reserve and time on the ground between missions." },
  { id: "naval", kind: "naval", label: "Naval operations", about: "How ships fight, lay mines and land troops." },
  { id: "supply", kind: "supply", label: "Supply", about: "How land units take on ammunition and fuel." },
  { id: "doctrines", kind: "doctrine", label: "Doctrines", about: "How the computer plays a side: its own sides, and a side you hand to it during a run." },
];

/** A record's sourced numbers as rows, in the record's order; a table field (kill chance by target class) gives a row per entry. */
function rowsOf(kind: RecordKind, record: AnyRecord, changes: ReadonlyMap<string, number>): AssumptionRow[] {
  const rows: AssumptionRow[] = [];
  const add = (field: string, key: string | undefined, v: { value: number; confidence: Confidence; source?: Source }) => {
    const ref: AssumptionRef = key === undefined ? { kind, id: record.id, field } : { kind, id: record.id, field, key };
    const k = refKey(ref);
    const value = changes.get(k) ?? v.value;
    rows.push({
      ref,
      key: k,
      label: entryLabel(kind, field, key),
      unit: fieldLabel(kind, field).unit,
      base: v.value,
      value,
      changed: value !== v.value,
      confidence: v.confidence,
      source: v.source ?? null,
      locked: lockedReason(ref),
    });
  };
  for (const [field, v] of Object.entries(record)) {
    if (isSourced(v)) add(field, undefined, v as never);
    else if (typeof v === "object" && v !== null && !Array.isArray(v)) {
      for (const [key, e] of Object.entries(v)) if (isSourced(e)) add(field, key, e as never);
    }
  }
  return rows;
}

function entry(kind: RecordKind, record: AnyRecord, usedBy: string[], changes: ReadonlyMap<string, number>): AssumptionRecord {
  return {
    kind,
    id: record.id,
    name: record.name,
    confidence: record.confidence,
    review: record.review,
    generic: record.generic === true,
    sources: record.sources,
    notes: record.notes ?? null,
    usedBy,
    rows: rowsOf(kind, record, changes),
  };
}

/** Adds `name` to the list kept for `id` (once). */
function note(map: Map<string, string[]>, id: string, name: string): void {
  const list = map.get(id) ?? [];
  if (!list.includes(name)) list.push(name);
  map.set(id, list);
}

/** Every number the scenario's forces use, by group; groups the scenario does not use (air, naval with no aircraft or ships) are left out. */
export function assumptionsFor(scenario: Pick<Scenario, "units" | "sides" | "assumptions">): AssumptionGroup[] {
  const changes = new Map(scenario.assumptions.map((a) => [refKey(a), a.value]));
  const platforms = new Map<string, string[]>();
  for (const u of scenario.units) {
    for (const t of [u.template, ...u.aboard.map((a) => a.template)]) {
      const template = unitTemplate(t);
      for (const c of template?.composition ?? []) note(platforms, c.platformId, template!.name);
    }
  }
  const used = DATA.platform.filter((p) => platforms.has(p.id));
  const weapons = new Map<string, string[]>();
  const sensors = new Map<string, string[]>();
  const mobility = new Map<string, string[]>();
  for (const p of used) {
    for (const w of p.weapons) note(weapons, w.weaponId, p.name);
    for (const s of p.sensors) note(sensors, s, p.name);
    if (p.mobility) note(mobility, p.mobility, p.name);
  }
  const domains = new Set(used.map((p) => p.domain));
  const doctrines = new Map<string, string[]>();
  for (const side of SIDES) {
    const setup = scenario.sides[side];
    const d = doctrineFor(side, setup.doctrine);
    note(doctrines, d.id, setup.controller === "computer" ? `${side === "attacker" ? "Attacker" : "Defender"}` : `${side === "attacker" ? "Attacker" : "Defender"}, if handed to the computer`);
  }
  const standard = (records: readonly AnyRecord[], usedBy: string) =>
    records.filter((r) => r.id === STANDARD_RECORD).map((r): readonly [AnyRecord, string[]] => [r, [usedBy]]);
  const records: Record<GroupId, readonly (readonly [AnyRecord, string[]])[]> = {
    platforms: used.map((p) => [p, platforms.get(p.id)!] as const),
    weapons: DATA.weapon.filter((w) => weapons.has(w.id)).map((w) => [w, weapons.get(w.id)!] as const),
    sensors: DATA.sensor.filter((s) => sensors.has(s.id)).map((s) => [s, sensors.get(s.id)!] as const),
    mobility: DATA.mobility.filter((m) => mobility.has(m.id)).map((m) => [m, mobility.get(m.id)!] as const),
    detection: standard(DATA.detection, "Every unit"),
    combat: standard(DATA.combat, "Every unit"),
    air: domains.has("air") ? standard(DATA.air, "Every flight") : [],
    naval: domains.has("sea") ? standard(DATA.naval, "Every ship") : [],
    supply: standard(DATA.supply, "Every land unit"),
    doctrines: DATA.doctrine.filter((d) => doctrines.has(d.id)).map((d) => [d, doctrines.get(d.id)!] as const),
  };
  return GROUPS.filter((g) => records[g.id].length > 0).map((g) => ({
    id: g.id,
    label: g.label,
    about: g.about,
    records: records[g.id].map(([r, usedBy]) => entry(g.kind, r, usedBy, changes)),
  }));
}

/** Every row of the groups. */
export function allRows(groups: readonly AssumptionGroup[]): AssumptionRow[] {
  return groups.flatMap((g) => g.records.flatMap((r) => r.rows));
}

/** The scenario's changes that no longer match a number it uses (its forces changed since): kept, but they do nothing. */
export function unusedChanges(scenario: Pick<Scenario, "units" | "sides" | "assumptions">, groups: readonly AssumptionGroup[]): AssumptionRef[] {
  const rows = allRows(groups);
  return scenario.assumptions.filter((a) => !rows.some((r) => sameRef(r.ref, a)));
}

const BY_ID = {
  platform: new Map(DATA.platform.map((r) => [r.id, r])),
  weapon: new Map(DATA.weapon.map((r) => [r.id, r])),
  sensor: new Map(DATA.sensor.map((r) => [r.id, r])),
};

/**
 * Whether forces made of these platforms, for sides of these countries, run on generic placeholder data alone: the
 * platforms, their weapons and sensors, and the countries' inventories (sample countries', or none). The models of
 * combat, detection, supply and the rest are generic either way.
 */
export function genericDataOnly(platformIds: Iterable<string>, countries: Iterable<string | null>): boolean {
  for (const id of platformIds) {
    const p = BY_ID.platform.get(id);
    if (p?.generic !== true) return false;
    if (p.weapons.some((w) => BY_ID.weapon.get(w.weaponId)?.generic !== true)) return false;
    if (p.sensors.some((s) => BY_ID.sensor.get(s)?.generic !== true)) return false;
  }
  for (const c of countries) {
    const inventory = inventoryOf(c);
    if (inventory && inventory.generic !== true) return false;
  }
  return true;
}

/** Whether the scenario's forces, units aboard included, and its sides' inventories are all generic placeholder data. */
export function scenarioDataGeneric(scenario: Pick<Scenario, "units" | "sides">): boolean {
  const platforms = SIDES.flatMap((side) => [...platformsInUse(scenario.units, side).keys()]);
  return genericDataOnly(platforms, SIDES.map((side) => scenario.sides[side].country));
}

/** A changed number in words, for reports: "Generic large-calibre tank gun", "Kill chance per shot: heavy armour", 0.8 (data: 0.5). */
export interface ChangedNumber {
  key: string;
  record: string;
  label: string;
  unit: string;
  base: number | undefined;
  value: number;
}

export function describeAssumption(a: Assumption): ChangedNumber {
  const record = (DATA[a.kind] as readonly AnyRecord[]).find((r) => r.id === a.id);
  return {
    key: refKey(a),
    record: record?.name ?? a.id,
    label: entryLabel(a.kind, a.field, a.key),
    unit: fieldLabel(a.kind, a.field).unit,
    base: baseValue(a),
    value: a.value,
  };
}

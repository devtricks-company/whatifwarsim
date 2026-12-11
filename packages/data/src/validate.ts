import type { z } from "zod";
import { AiDoctrine, AirModel, CombatModel, CountryInventory, DetectionModel, MobilityProfile, NavalModel, Platform, Sensor, SupplyModel, UnitTemplate, Weapon } from "./schema";

export const COLLECTION_SCHEMAS = {
  platforms: Platform,
  weapons: Weapon,
  sensors: Sensor,
  unitTemplates: UnitTemplate,
  countries: CountryInventory,
  mobility: MobilityProfile,
  detection: DetectionModel,
  combat: CombatModel,
  air: AirModel,
  naval: NavalModel,
  supply: SupplyModel,
  ai: AiDoctrine,
} as const;

export type CollectionName = keyof typeof COLLECTION_SCHEMAS;

/** Folder name of each collection inside the data package. */
export const COLLECTION_DIRS: Record<CollectionName, string> = {
  platforms: "platforms",
  weapons: "weapons",
  sensors: "sensors",
  unitTemplates: "unit-templates",
  countries: "countries",
  mobility: "mobility",
  detection: "detection",
  combat: "combat",
  air: "air",
  naval: "naval",
  supply: "supply",
  ai: "ai",
};

export interface RawFile {
  /** Path or name used in error messages. */
  file: string;
  /** Parsed JSON content; must be an array of records. */
  data: unknown;
}

export type RawDatabase = Record<CollectionName, RawFile[]>;

export interface Database {
  platforms: Platform[];
  weapons: Weapon[];
  sensors: Sensor[];
  unitTemplates: UnitTemplate[];
  countries: CountryInventory[];
  mobility: MobilityProfile[];
  detection: DetectionModel[];
  combat: CombatModel[];
  air: AirModel[];
  naval: NavalModel[];
  supply: SupplyModel[];
  ai: AiDoctrine[];
}

export interface ValidationIssue {
  file: string;
  record?: string;
  message: string;
}

export interface ValidationResult {
  db: Database;
  issues: ValidationIssue[];
}

interface Located<T> {
  file: string;
  record: T;
}

/** Check schemas, unique ids and cross-references. Browser-safe (no file access). */
export function validateDatabase(raw: RawDatabase): ValidationResult {
  const issues: ValidationIssue[] = [];

  const platforms = parseFiles(raw.platforms, Platform, issues);
  const weapons = parseFiles(raw.weapons, Weapon, issues);
  const sensors = parseFiles(raw.sensors, Sensor, issues);
  const unitTemplates = parseFiles(raw.unitTemplates, UnitTemplate, issues);
  const countries = parseFiles(raw.countries, CountryInventory, issues);
  const mobility = parseFiles(raw.mobility, MobilityProfile, issues);
  const detection = parseFiles(raw.detection, DetectionModel, issues);
  const combat = parseFiles(raw.combat, CombatModel, issues);
  const air = parseFiles(raw.air, AirModel, issues);
  const naval = parseFiles(raw.naval, NavalModel, issues);
  const supply = parseFiles(raw.supply, SupplyModel, issues);
  const ai = parseFiles(raw.ai, AiDoctrine, issues);

  const platformIds = uniqueKeys(platforms, (r) => r.id, "platform id", issues);
  const weaponIds = uniqueKeys(weapons, (r) => r.id, "weapon id", issues);
  const sensorIds = uniqueKeys(sensors, (r) => r.id, "sensor id", issues);
  uniqueKeys(unitTemplates, (r) => r.id, "unit template id", issues);
  uniqueKeys(countries, (r) => r.country, "country", issues);
  const mobilityIds = uniqueKeys(mobility, (r) => r.id, "mobility profile", issues);
  uniqueKeys(detection, (r) => r.id, "detection model", issues);
  uniqueKeys(combat, (r) => r.id, "combat model", issues);
  uniqueKeys(air, (r) => r.id, "air model", issues);
  uniqueKeys(naval, (r) => r.id, "naval model", issues);
  uniqueKeys(supply, (r) => r.id, "supply model", issues);
  uniqueKeys(ai, (r) => r.id, "AI doctrine", issues);
  const weaponById = new Map(weapons.map((w) => [w.record.id, w.record]));

  for (const { file, record } of platforms) {
    for (const w of record.weapons) {
      if (!weaponIds.has(w.weaponId)) issues.push({ file, record: record.id, message: `unknown weapon "${w.weaponId}"` });
      else if (weaponById.get(w.weaponId)?.kind === "mine" && (record.domain !== "sea" || w.load === undefined)) {
        // Laying ends when they run out, and only ships lay them (for now).
        issues.push({ file, record: record.id, message: `mines ("${w.weaponId}") go only on ships, with a counted load` });
      }
      // Land units and ships are resupplied by weight (ships at a depot or naval base); aircraft rearm at their base.
      else if ((record.domain === "land" || record.domain === "sea") && w.load !== undefined && !weaponById.get(w.weaponId)?.roundWeightKg) {
        issues.push({ file, record: record.id, message: `weapon "${w.weaponId}" has a counted load but no roundWeightKg to resupply it by` });
      }
    }
    for (const s of record.sensors) {
      if (!sensorIds.has(s)) issues.push({ file, record: record.id, message: `unknown sensor "${s}"` });
    }
    if (record.mobility && !mobilityIds.has(record.mobility)) {
      issues.push({ file, record: record.id, message: `no mobility profile for "${record.mobility}"` });
    }
  }
  for (const { file, record } of unitTemplates) {
    for (const c of record.composition) {
      if (!platformIds.has(c.platformId)) issues.push({ file, record: record.id, message: `unknown platform "${c.platformId}"` });
    }
  }
  for (const { file, record } of countries) {
    const listed = new Set<string>();
    for (const e of record.entries) {
      if (!platformIds.has(e.platformId)) issues.push({ file, record: record.country, message: `unknown platform "${e.platformId}"` });
      // A second entry would be counted twice: write the total once.
      if (listed.has(e.platformId)) issues.push({ file, record: record.country, message: `platform "${e.platformId}" is listed more than once` });
      listed.add(e.platformId);
    }
    for (const id of record.unlimited) {
      if (!platformIds.has(id)) issues.push({ file, record: record.country, message: `unknown platform "${id}"` });
      if (listed.has(id)) issues.push({ file, record: record.country, message: `platform "${id}" is both counted and unlimited` });
      listed.add(id);
    }
  }

  const strip = <T>(list: Located<T>[]) => list.map((l) => l.record);
  return {
    db: {
      platforms: strip(platforms),
      weapons: strip(weapons),
      sensors: strip(sensors),
      unitTemplates: strip(unitTemplates),
      countries: strip(countries),
      mobility: strip(mobility),
      detection: strip(detection),
      combat: strip(combat),
      air: strip(air),
      naval: strip(naval),
      supply: strip(supply),
      ai: strip(ai),
    },
    issues,
  };
}

function parseFiles<S extends z.ZodType>(files: RawFile[], schema: S, issues: ValidationIssue[]): Located<z.output<S>>[] {
  const out: Located<z.output<S>>[] = [];
  for (const { file, data } of files) {
    if (!Array.isArray(data)) {
      issues.push({ file, message: "file must contain a JSON array of records" });
      continue;
    }
    data.forEach((item: unknown, index) => {
      const result = schema.safeParse(item);
      if (result.success) {
        out.push({ file, record: result.data });
        return;
      }
      for (const issue of result.error.issues) {
        const path = issue.path.map(String).join(".");
        issues.push({ file, record: labelOf(item, index), message: path ? `${path}: ${issue.message}` : issue.message });
      }
    });
  }
  return out;
}

function uniqueKeys<T>(list: Located<T>[], key: (r: T) => string, what: string, issues: ValidationIssue[]): Set<string> {
  const seen = new Map<string, string>();
  for (const { file, record } of list) {
    const k = key(record);
    const first = seen.get(k);
    if (first !== undefined) issues.push({ file, record: k, message: `duplicate ${what} (first defined in ${first})` });
    else seen.set(k, file);
  }
  return new Set(seen.keys());
}

function labelOf(item: unknown, index: number): string {
  if (item && typeof item === "object") {
    const o = item as Record<string, unknown>;
    if (typeof o.id === "string") return o.id;
    if (typeof o.country === "string") return o.country;
  }
  return `#${index}`;
}

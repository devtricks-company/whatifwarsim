import { describe, expect, it } from "vitest";
import { validateDatabase, type RawDatabase } from "../src";
import { loadRawDatabase } from "../src/node/load";

const SOURCE = [{ citation: "test" }];

function emptyDb(): RawDatabase {
  return { platforms: [], weapons: [], sensors: [], unitTemplates: [], countries: [] };
}

const weapon = {
  id: "w1",
  name: "Weapon",
  kind: "tank-gun",
  minRangeKm: { value: 0, confidence: "low" },
  maxRangeKm: { value: 3, confidence: "low" },
  pk: { "heavy-armor": { value: 0.5, confidence: "low" } },
  sources: SOURCE,
  confidence: "low",
  review: "draft",
};

const platform = {
  id: "p1",
  name: "Platform",
  domain: "land",
  category: "tank",
  targetClass: "heavy-armor",
  signature: "high",
  maxSpeedKph: { value: 60, confidence: "low" },
  weapons: [{ weaponId: "w1", count: 1 }],
  sources: SOURCE,
  confidence: "low",
  review: "draft",
};

describe("data validation", () => {
  it("the database on disk is valid", () => {
    const { db, issues } = validateDatabase(loadRawDatabase());
    expect(issues).toEqual([]);
    expect(db.platforms.length).toBeGreaterThan(0);
  });

  it("accepts a consistent minimal database", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "w.json", data: [weapon] });
    raw.platforms.push({ file: "p.json", data: [platform] });
    expect(validateDatabase(raw).issues).toEqual([]);
  });

  it("reports references to unknown records", () => {
    const raw = emptyDb();
    raw.platforms.push({ file: "p.json", data: [platform] });
    const { issues } = validateDatabase(raw);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain('unknown weapon "w1"');
  });

  it("reports duplicate ids", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "a.json", data: [weapon] }, { file: "b.json", data: [weapon] });
    const { issues } = validateDatabase(raw);
    expect(issues.map((i) => i.message)).toEqual([expect.stringContaining("duplicate weapon id")]);
  });

  it("requires provenance on every record", () => {
    const raw = emptyDb();
    const { sources: _sources, ...noSources } = weapon;
    raw.weapons.push({ file: "w.json", data: [noSources] });
    const { issues } = validateDatabase(raw);
    expect(issues.some((i) => i.message.startsWith("sources"))).toBe(true);
  });

  it("requires a confidence level on key numbers", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "w.json", data: [{ ...weapon, maxRangeKm: { value: 3 } }] });
    const { issues } = validateDatabase(raw);
    expect(issues.some((i) => i.message.startsWith("maxRangeKm.confidence"))).toBe(true);
  });

  it("rejects files that are not arrays", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "w.json", data: weapon });
    expect(validateDatabase(raw).issues[0]?.message).toContain("JSON array");
  });
});

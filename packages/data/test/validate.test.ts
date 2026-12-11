import { describe, expect, it } from "vitest";
import { MobilityClass, validateDatabase, type RawDatabase } from "../src";
import { loadRawDatabase } from "../src/node/load";

const SOURCE = [{ citation: "test" }];

/** No records except the real march rates (every land vehicle needs those). */
function emptyDb(): RawDatabase {
  const mobility = loadRawDatabase().mobility;
  return { platforms: [], weapons: [], sensors: [], unitTemplates: [], countries: [], mobility, detection: [], combat: [], air: [], naval: [], supply: [], ai: [] };
}

const weapon = {
  id: "w1",
  name: "Weapon",
  kind: "tank-gun",
  minRangeKm: { value: 0, confidence: "low" },
  maxRangeKm: { value: 3, confidence: "low" },
  ratePerMin: { value: 3, confidence: "low" },
  roundWeightKg: { value: 20, confidence: "low" },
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
  rangeKm: { value: 400, confidence: "low" },
  fuelCapacityL: { value: 1000, confidence: "low" },
  mobility: "tracked",
  weightT: { value: 50, confidence: "low" },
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

  it("checks a country's inventory: known platforms, each listed once", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "w.json", data: [weapon] });
    raw.platforms.push({ file: "p.json", data: [platform] });
    const count = { value: 10, confidence: "low" };
    const inventory = { country: "XSA", name: "Sample", asOf: 2026, entries: [{ platformId: "p1", count }], sources: SOURCE, confidence: "low", review: "draft" };
    raw.countries.push({ file: "c.json", data: [inventory] });
    expect(validateDatabase(raw).issues).toEqual([]);
    inventory.entries.push({ platformId: "p1", count }, { platformId: "p2", count });
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(['platform "p1" is listed more than once', 'unknown platform "p2"']);
  });

  it("lets an inventory field support platforms in any number, each once and not also counted", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "w.json", data: [weapon] });
    raw.platforms.push({ file: "p.json", data: [platform, { ...platform, id: "truck" }] });
    const count = { value: 10, confidence: "low" };
    const inventory = { country: "XSA", name: "Sample", asOf: 2026, entries: [{ platformId: "p1", count }], unlimited: ["truck"], sources: SOURCE, confidence: "low", review: "draft" };
    raw.countries.push({ file: "c.json", data: [inventory] });
    const { db, issues } = validateDatabase(raw);
    expect(issues).toEqual([]);
    expect(db.countries[0]?.unlimited).toEqual(["truck"]);
    inventory.unlimited = ["p1", "p9"];
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(['platform "p1" is both counted and unlimited', 'unknown platform "p9"']);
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

  it("has march rates for every mobility class", () => {
    const { db } = validateDatabase(loadRawDatabase());
    expect(db.mobility.map((m) => m.id).sort()).toEqual([...MobilityClass.options].sort());
  });

  it("has the standard detection, combat, air, naval and supply models, and doctrines for defence and attack", () => {
    const { db } = validateDatabase(loadRawDatabase());
    expect(db.detection.map((d) => d.id)).toContain("standard");
    expect(db.combat.map((d) => d.id)).toContain("standard");
    expect(db.air.map((d) => d.id)).toContain("standard");
    expect(db.naval.map((d) => d.id)).toContain("standard");
    expect(db.supply.map((d) => d.id)).toContain("standard");
    expect(db.ai.map((d) => [d.id, d.posture])).toEqual([
      ["positional-defence", "defence"],
      ["mobile-defence", "defence"],
      ["deliberate-attack", "attack"],
      ["rapid-advance", "attack"],
    ]);
  });

  it("asks of a doctrine the numbers its posture uses, and only those", () => {
    const raw = emptyDb();
    const [defence, , attack] = loadRawDatabase().ai[0]!.data as Record<string, unknown>[];
    const { counterattackKm, ...noCounterattack } = defence!;
    raw.ai.push({
      file: "ai.json",
      data: [
        { ...noCounterattack, id: "d1" },
        { ...defence, id: "d2", boundKm: attack!.boundKm },
        { ...attack, id: "a1", counterattackKm },
        { ...attack, id: "a2", cohesionKm: undefined },
      ],
    });
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([
      "counterattackKm: a doctrine in defence needs counterattackKm",
      "boundKm: boundKm is only for doctrines in attack",
      "counterattackKm: counterattackKm is only for doctrines in defence",
      "cohesionKm: a doctrine in attack needs cohesionKm",
    ]);
  });

  it("refuses an AI doctrine that gives up the chase before it reaches the edge of its zone", () => {
    const raw = emptyDb();
    const [doctrine] = loadRawDatabase().ai[0]!.data as Record<string, unknown>[];
    raw.ai.push({ file: "ai.json", data: [{ ...doctrine, pursuitKm: { value: 1, confidence: "low" } }] });
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(["pursuitKm: pursuitKm must be ≥ engageRadiusKm"]);
  });

  it("requires a land vehicle's range and fuel, and a top speed of 0 for fixed installations only", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "w.json", data: [weapon] });
    const { rangeKm: _r, fuelCapacityL: _f, ...noFuel } = platform;
    raw.platforms.push({ file: "p.json", data: [noFuel] });
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("land vehicles need rangeKm and fuelCapacityL")]);

    const { mobility: _m, weightT: _wt, ...noMobility } = platform;
    raw.platforms[0] = { file: "p.json", data: [noMobility] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("fixed installation with maxSpeedKph 0")]);
    raw.platforms[0] = { file: "p.json", data: [{ ...noMobility, maxSpeedKph: { value: 0, confidence: "low" }, cargoCapacityT: { value: 500, confidence: "low" } }] };
    expect(validateDatabase(raw).issues).toEqual([]);
    raw.platforms[0] = { file: "p.json", data: [{ ...platform, maxSpeedKph: { value: 0, confidence: "low" } }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("fixed installation with maxSpeedKph 0")]);
  });

  it("requires a cruise speed and range for aircraft, and a cruise speed within top speed", () => {
    const raw = emptyDb();
    const { mobility: _m, weightT: _wt, ...airframe } = platform;
    const aircraft = { ...airframe, id: "a1", domain: "air", category: "fighter", targetClass: "fixed-wing", weapons: [] };
    raw.platforms.push({ file: "a.json", data: [aircraft] });
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("aircraft need cruiseSpeedKph and rangeKm")]);

    raw.platforms[0] = {
      file: "a.json",
      data: [{ ...aircraft, cruiseSpeedKph: { value: 900, confidence: "low" }, rangeKm: { value: 2000, confidence: "low" } }],
    };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(["cruiseSpeedKph: cruiseSpeedKph must be ≤ maxSpeedKph"]);
  });

  it("requires a ship's cruise speed and mast height, and keeps mobility classes for land and heights for ships", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "w.json", data: [weapon] });
    const { mobility: _m, rangeKm: _r, fuelCapacityL: _f, weightT: _wt, ...hull } = platform;
    const ship = { ...hull, id: "s1", domain: "sea", category: "frigate", targetClass: "surface-ship", weapons: [] };
    raw.platforms.push({ file: "s.json", data: [ship] });
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("ships need cruiseSpeedKph and heightM")]);

    const sailing = { ...ship, cruiseSpeedKph: { value: 30, confidence: "low" }, heightM: { value: 25, confidence: "low" } };
    raw.platforms[0] = { file: "s.json", data: [sailing] };
    expect(validateDatabase(raw).issues).toEqual([]);

    raw.platforms[0] = { file: "s.json", data: [{ ...sailing, mobility: "foot" }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(["mobility: only land platforms have a mobility class"]);
    raw.platforms[0] = { file: "p.json", data: [{ ...platform, heightM: { value: 3, confidence: "low" } }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(["heightM: only ships have a heightM"]);
  });

  it("requires a missile in flight's speed, flight height and signature, and keeps those to missiles in flight", () => {
    const raw = emptyDb();
    const missile = { ...weapon, kind: "anti-ship-missile", pk: { "surface-ship": { value: 0.5, confidence: "low" } }, salvo: 2 };
    raw.weapons.push({ file: "w.json", data: [missile] });
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("need speedMps, flightHeightM and signature")]);

    const flying = { ...missile, speedMps: { value: 280, confidence: "low" }, flightHeightM: { value: 5, confidence: "low" }, signature: "low" };
    raw.weapons[0] = { file: "w.json", data: [flying] };
    expect(validateDatabase(raw).issues).toEqual([]);

    raw.weapons[0] = { file: "w.json", data: [{ ...weapon, signature: "low" }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(["flightHeightM: only anti-ship and cruise missiles have a flightHeightM and a signature"]);
  });

  it("requires a mine's danger width, keeps mines to ships with a counted load, and sweeping to ships", () => {
    const raw = emptyDb();
    const mine = { ...weapon, kind: "mine", pk: { "surface-ship": { value: 0.5, confidence: "low" } } };
    raw.weapons.push({ file: "w.json", data: [mine] });
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("mines need a dangerWidthM")]);
    raw.weapons[0] = { file: "w.json", data: [{ ...mine, dangerWidthM: { value: 60, confidence: "low" } }] };
    expect(validateDatabase(raw).issues).toEqual([]);
    raw.weapons.push({ file: "w2.json", data: [{ ...weapon, id: "w2", dangerWidthM: { value: 60, confidence: "low" } }] });
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("only mines have one")]);
    raw.weapons.pop();

    const { mobility: _m, rangeKm: _r, fuelCapacityL: _f, weightT: _wt, ...hull } = platform;
    const ship = { ...hull, domain: "sea", cruiseSpeedKph: { value: 20, confidence: "low" }, heightM: { value: 15, confidence: "low" } };
    raw.platforms.push({ file: "p.json", data: [{ ...ship, weapons: [{ weaponId: "w1", count: 2, load: 12 }] }] });
    expect(validateDatabase(raw).issues).toEqual([]);
    raw.platforms[0] = { file: "p.json", data: [{ ...ship, weapons: [{ weaponId: "w1", count: 2 }] }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(['mines ("w1") go only on ships, with a counted load']);
    raw.platforms[0] = { file: "p.json", data: [{ ...platform, weapons: [{ weaponId: "w1", count: 2, load: 12 }] }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(['mines ("w1") go only on ships, with a counted load']);

    raw.platforms[0] = { file: "p.json", data: [{ ...ship, weapons: [], sweepRatePerHour: { value: 4, confidence: "low" } }] };
    expect(validateDatabase(raw).issues).toEqual([]);
    raw.platforms[0] = { file: "p.json", data: [{ ...platform, weapons: [], sweepRatePerHour: { value: 4, confidence: "low" } }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(["sweepRatePerHour: only ships clear mines (sweepRatePerHour)"]);
  });

  it("requires a weight for land platforms that move, and keeps lift and landing rates to ships, together", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "w.json", data: [weapon] });
    const { weightT: _wt, ...weightless } = platform;
    raw.platforms.push({ file: "p.json", data: [weightless] });
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("land platforms that move need a weightT")]);

    const { mobility: _m, rangeKm: _r, fuelCapacityL: _f, ...hull } = weightless;
    const ship = { ...hull, domain: "sea", category: "amphibious-ship", targetClass: "surface-ship", weapons: [], cruiseSpeedKph: { value: 28, confidence: "low" }, heightM: { value: 25, confidence: "low" } };
    const lift = { liftCapacityT: { value: 600, confidence: "low" }, landingRateTPerHour: { value: 250, confidence: "low" } };
    raw.platforms[0] = { file: "p.json", data: [{ ...ship, ...lift }] };
    expect(validateDatabase(raw).issues).toEqual([]);
    raw.platforms[0] = { file: "p.json", data: [{ ...ship, weightT: { value: 5000, confidence: "low" } }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("only they have one")]);
    raw.platforms[0] = { file: "p.json", data: [{ ...ship, liftCapacityT: lift.liftCapacityT }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([
      "landingRateTPerHour: a landing ship or transport helicopter needs both liftCapacityT and landingRateTPerHour",
    ]);
    raw.platforms[0] = { file: "p.json", data: [{ ...platform, ...lift }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(["liftCapacityT: only ships and helicopters carry troops (liftCapacityT)"]);
  });

  it("lets helicopters carry troops, and needs them to say how low they fly", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "w.json", data: [weapon] });
    const { mobility: _m, weightT: _wt, fuelCapacityL: _f, ...airframe } = platform;
    const fly = { cruiseSpeedKph: { value: 250, confidence: "low" }, rangeKm: { value: 500, confidence: "low" }, maxSpeedKph: { value: 290, confidence: "low" } };
    const helo = { ...airframe, ...fly, domain: "air", category: "transport-helicopter", targetClass: "rotary-wing", weapons: [] };
    const low = { flightAltitudeM: { value: 50, confidence: "low" } };
    const lift = { liftCapacityT: { value: 4, confidence: "low" }, landingRateTPerHour: { value: 120, confidence: "low" } };
    raw.platforms.push({ file: "h.json", data: [{ ...helo, ...low, ...lift }] });
    expect(validateDatabase(raw).issues).toEqual([]);
    raw.platforms[0] = { file: "h.json", data: [{ ...helo, ...lift }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("helicopters need a flightAltitudeM")]);
    raw.platforms[0] = { file: "h.json", data: [{ ...helo, ...low, ...lift, category: "transport-aircraft", targetClass: "fixed-wing" }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("only ships and helicopters carry troops")]);
    raw.platforms[0] = { file: "h.json", data: [{ ...platform, ...low }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(["flightAltitudeM: only aircraft have a flightAltitudeM"]);
  });

  it("accepts a weapon load (rounds carried) and rejects a zero one", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "w.json", data: [weapon] });
    raw.platforms.push({ file: "p.json", data: [{ ...platform, weapons: [{ weaponId: "w1", count: 1, load: 4 }] }] });
    expect(validateDatabase(raw).issues).toEqual([]);
    raw.platforms[0] = { file: "p.json", data: [{ ...platform, weapons: [{ weaponId: "w1", count: 1, load: 0 }] }] };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual([expect.stringContaining("weapons.0.load")]);
  });

  it("needs a round weight to resupply a land platform's counted load by", () => {
    const raw = emptyDb();
    const { roundWeightKg: _w, ...weightless } = weapon;
    raw.weapons.push({ file: "w.json", data: [weightless] });
    raw.platforms.push({ file: "p.json", data: [{ ...platform, weapons: [{ weaponId: "w1", count: 1, load: 40 }] }] });
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(['weapon "w1" has a counted load but no roundWeightKg to resupply it by']);
    // Ships rearm by weight too, alongside a naval base.
    const { mobility: _m, rangeKm: _r, fuelCapacityL: _f, weightT: _wt, ...hull } = platform;
    raw.platforms[0] = {
      file: "p.json",
      data: [
        {
          ...hull,
          domain: "sea",
          category: "frigate",
          targetClass: "surface-ship",
          cruiseSpeedKph: { value: 30, confidence: "low" },
          heightM: { value: 25, confidence: "low" },
          weapons: [{ weaponId: "w1", count: 1, load: 40 }],
        },
      ],
    };
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(['weapon "w1" has a counted load but no roundWeightKg to resupply it by']);
    // Aircraft rearm at their base: no weight needed.
    raw.platforms[0] = {
      file: "p.json",
      data: [{ ...platform, domain: "air", category: "fighter", cruiseSpeedKph: { value: 50, confidence: "low" }, mobility: undefined, weightT: undefined, weapons: [{ weaponId: "w1", count: 1, load: 4 }] }],
    };
    expect(validateDatabase(raw).issues).toEqual([]);
  });

  it("reports a platform whose mobility class has no march rates", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "w.json", data: [weapon] });
    raw.mobility = [];
    raw.platforms.push({ file: "p.json", data: [{ ...platform, mobility: "wheeled" }] });
    expect(validateDatabase(raw).issues.map((i) => i.message)).toEqual(['no mobility profile for "wheeled"']);
  });

  it("rejects files that are not arrays", () => {
    const raw = emptyDb();
    raw.weapons.push({ file: "w.json", data: weapon });
    expect(validateDatabase(raw).issues[0]?.message).toContain("JSON array");
  });
});

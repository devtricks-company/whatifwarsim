import detectionRecords from "@whatifsim/data/detection/generic.json";
import navalRecords from "@whatifsim/data/naval/generic.json";
import platformRecords from "@whatifsim/data/platforms/generic.json";
import sensorRecords from "@whatifsim/data/sensors/generic.json";
import { liftCapacityT, unitWeightT } from "@whatifsim/sim";
import { describe, expect, it } from "vitest";
import {
  AI_DOCTRINES,
  AI_MODEL,
  AIR_MODEL,
  COMBAT_MODEL,
  DETECTION_MODEL,
  detectionModelFromRecords,
  NAVAL_MODEL,
  navalModelFromRecords,
  platformProfile,
  platformProfilesFromRecords,
  SIM_RULES,
  SUPPLY_MODEL,
  templateUnit,
  unitFromTemplate,
  WEAPONS,
} from "../src/run/simRules";

describe("detection model from the data package", () => {
  it("turns the standard record into plain numbers", () => {
    expect(DETECTION_MODEL.scanSeconds).toBe(30);
    expect(DETECTION_MODEL.memorySeconds).toBe(1800);
    expect(DETECTION_MODEL.signatureFactor).toEqual({ "very-low": 0.15, low: 0.6, medium: 0.8, high: 1, "very-high": 1.2 });
    expect(DETECTION_MODEL.concealment.forest).toBe(0.4);
    expect(DETECTION_MODEL.clutterHeightM).toEqual({ open: 0, rough: 0, forest: 15, urban: 10, wetland: 0 });
  });

  it("refuses data without the requested record, or that does not match the schema", () => {
    expect(() => detectionModelFromRecords(detectionRecords, "other")).toThrow(/other/);
    expect(() => detectionModelFromRecords([{ ...detectionRecords[0], scanSeconds: { value: -1, confidence: "unverified" } }])).toThrow();
  });
});

describe("weapons and combat model from the data package", () => {
  it("turns weapon records into plain numbers, in metres, with artillery marked as indirect fire", () => {
    expect(WEAPONS["generic-tank-gun"]).toEqual({
      name: "Generic large-calibre tank gun",
      minRangeM: 0,
      maxRangeM: 3000,
      ratePerMin: 3,
      pk: { "heavy-armor": 0.5, "light-armor": 0.7, "soft-vehicle": 0.8, structure: 0.4 },
      indirect: false,
      roundKg: 20,
    });
    expect(WEAPONS["generic-howitzer"]).toMatchObject({ minRangeM: 3000, maxRangeM: 24000, indirect: true });
    expect(WEAPONS["generic-tank-gun"]!.missile).toBeUndefined();
  });

  it("marks anti-ship missiles as missiles in flight, with their speed, flight height, signature and salvo", () => {
    expect(WEAPONS["generic-anti-ship-missile"]).toMatchObject({
      maxRangeM: 120_000,
      indirect: false,
      pk: { "surface-ship": 0.5 },
      missile: { speedMps: 280, heightM: 5, signature: "low", salvo: 4 },
    });
    // SAMs and close-in weapons can shoot them down; neither flies as a missile in flight itself.
    expect(WEAPONS["generic-sam"]!.pk.missile).toBeGreaterThan(0);
    expect(WEAPONS["generic-ciws"]).toMatchObject({ maxRangeM: 2000, pk: { missile: 0.2 } });
    expect(WEAPONS["generic-sam"]!.missile).toBeUndefined();
  });

  it("turns the standard combat record into plain numbers", () => {
    expect(COMBAT_MODEL).toMatchObject({ intervalSeconds: 15, breakpoint: 0.5, standoff: 0.8, cover: { forest: 0.6, urban: 0.5 } });
  });

  it("turns the standard air record into plain numbers, in seconds", () => {
    expect(AIR_MODEL).toEqual({ cruiseAltitudeM: 5000, turnaroundSeconds: 3600, fuelReserve: 0.2, airborneFireShare: 0.25, airDefenseShare: 0.25 });
    expect(WEAPONS["generic-sam"]).toMatchObject({ minRangeM: 3000, maxRangeM: 40000, indirect: false });
  });

  it("turns the AI doctrines into plain numbers, in metres; the defender's default is the engine's fallback", () => {
    expect(AI_DOCTRINES.map((d) => `${d.id} ${d.posture}`)).toEqual([
      "positional-defence defence",
      "mobile-defence defence",
      "deliberate-attack attack",
      "rapid-advance attack",
    ]);
    expect(AI_MODEL).toEqual({
      name: "Positional defence",
      posture: "defence",
      thinkSeconds: 60,
      engageRadiusM: 5000,
      pursuitM: 8000,
      minAttackStrength: 0.6,
      maxAttackSuppression: 0.25,
      resupplyLevel: 0.5,
      postToleranceM: 500,
      counterattackM: 0,
      boundM: 0,
      cohesionM: 0,
    });
    expect(AI_DOCTRINES.find((d) => d.id === "deliberate-attack")!.model).toMatchObject({ boundM: 2000, cohesionM: 1500, counterattackM: 0 });
    expect(AI_DOCTRINES.find((d) => d.id === "mobile-defence")!.model).toMatchObject({ counterattackM: 15000, boundM: 0 });
    expect(SIM_RULES.ai).toBe(AI_MODEL);
  });

  it("turns the standard naval record into plain numbers", () => {
    expect(NAVAL_MODEL).toEqual({ fireShare: 0.1, movingFireFactor: 0.8, minefieldRadiusM: 1500, shoreRangeM: 2000 });
    expect(SIM_RULES.naval).toBe(NAVAL_MODEL);
    expect(() => navalModelFromRecords(navalRecords, "other")).toThrow(/other/);
    expect(WEAPONS["generic-naval-gun"]).toMatchObject({ maxRangeM: 16000, indirect: false, roundKg: 12 });
  });

  it("turns the standard supply record into plain numbers: metres, and a share of a full load per hour", () => {
    expect(SUPPLY_MODEL).toEqual({ intervalSeconds: 60, rangeM: 2000, refillPerHour: 2, lowLevel: 0.25, maxSuppression: 0.05 });
    expect(SIM_RULES.supply).toBe(SUPPLY_MODEL);
  });
});

describe("units from templates", () => {
  it("lets infantry ride in the unit's vehicles and shows enemies its most visible platforms", () => {
    const mech = templateUnit("generic-mech-infantry-company");
    expect(mech).toMatchObject({ mobility: "tracked", maxSpeedKph: 65, targetClass: "light-armor", signature: "medium" });
    expect(mech.elements.map((e) => [e.platform, e.count, e.initial])).toEqual([
      ["generic-ifv", 14, 14],
      ["generic-infantry-squad", 9, 9],
    ]);
    // Each sensor once, from every platform type.
    expect(mech.sensors.map((s) => s.rangeM)).toEqual([4000, 2000]);
  });

  it("moves at the pace of its slowest vehicle, and on foot when it has none", () => {
    const mixed = unitFromTemplate([
      { platformId: "generic-mbt", count: 2 },
      { platformId: "generic-recon-vehicle", count: 2 },
    ]);
    expect(mixed).toMatchObject({ mobility: "tracked", maxSpeedKph: 60, targetClass: "heavy-armor" });
    expect(unitFromTemplate([{ platformId: "generic-infantry-squad", count: 3 }])).toMatchObject({ mobility: "foot", maxSpeedKph: 5 });
    expect(() => templateUnit("no-such-template")).toThrow(/no-such-template/);
    expect(() => unitFromTemplate([{ platformId: "nope", count: 1 }])).toThrow(/nope/);
  });

  it("makes a flight of aircraft: no mobility class, cruise speed and flying time from the data, a counted load of weapons", () => {
    const fighters = templateUnit("generic-fighter-flight");
    expect(fighters).toMatchObject({ mobility: null, maxSpeedKph: 2000, targetClass: "fixed-wing", signature: "medium" });
    // 2,500 km at 900 km/h.
    expect(fighters.flight).toEqual({ cruiseKph: 900, enduranceSeconds: 10000 });
    expect(fighters.elements).toEqual([
      { platform: "generic-fighter", name: "Generic fighter", targetClass: "fixed-wing", count: 4, initial: 4, weapons: [{ weapon: "generic-aam", count: 1, load: 4 }] },
    ]);
    // A flight's fuel is its flying time.
    expect(fighters.fuelRangeKm).toBeNull();
    expect(templateUnit("generic-sam-battery")).toMatchObject({ mobility: "wheeled", flight: null });
    expect(() =>
      unitFromTemplate([
        { platformId: "generic-fighter", count: 2 },
        { platformId: "generic-mbt", count: 2 },
      ]),
    ).toThrow(/either all aircraft or all land/);
  });

  it("fills vehicles' tanks by weight and drives as far as the shortest-legged vehicle", () => {
    const mech = templateUnit("generic-mech-infantry-company");
    // 600 L of diesel at 0.84 kg/L; the squads ride and carry no fuel.
    expect(mech.fuelRangeKm).toBe(500);
    expect(mech.elements[0]!.fuelT).toBeCloseTo(0.504, 9);
    expect(mech.elements[1]!.fuelT).toBeUndefined();
    const mixed = unitFromTemplate([
      { platformId: "generic-mbt", count: 1 },
      { platformId: "generic-recon-vehicle", count: 1 },
    ]);
    expect(mixed.fuelRangeKm).toBe(450);
    expect(unitFromTemplate([{ platformId: "generic-infantry-squad", count: 3 }]).fuelRangeKm).toBeNull();
  });

  it("makes supply units that carry cargo, and depots that never move", () => {
    const trucks = templateUnit("generic-supply-platoon");
    expect(trucks).toMatchObject({ mobility: "wheeled", fuelRangeKm: 600, flight: null });
    expect(trucks.elements[0]).toMatchObject({ count: 10, cargoT: 10, weapons: [] });
    const depot = templateUnit("generic-supply-depot");
    expect(depot).toMatchObject({ mobility: null, maxSpeedKph: 0, flight: null, fuelRangeKm: null, targetClass: "structure" });
    expect(depot.elements[0]).toMatchObject({ count: 4, cargoT: 500 });
    expect(() =>
      unitFromTemplate([
        { platformId: "generic-supply-depot", count: 1 },
        { platformId: "generic-supply-truck", count: 2 },
      ]),
    ).toThrow(/fixed installation/);
  });

  it("makes ships that sail at their cruise speed, look from their mast, burn no fuel and rearm by weight", () => {
    const frigate = templateUnit("generic-frigate");
    expect(frigate).toMatchObject({ mobility: "sea", maxSpeedKph: 33, heightM: 30, flight: null, fuelRangeKm: null, targetClass: "surface-ship" });
    expect(frigate.sensors.map((s) => s.rangeM)).toEqual([60000, 60000]);
    expect(frigate.elements[0]!.weapons).toEqual([
      { weapon: "generic-naval-gun", count: 1, load: 400 },
      { weapon: "generic-anti-ship-missile", count: 8, load: 1 },
      { weapon: "generic-sam", count: 1, load: 16 },
      { weapon: "generic-ciws", count: 1, load: 40 },
    ]);
    expect(templateUnit("generic-surface-group").elements[0]!.count).toBe(2);
    expect(templateUnit("generic-naval-base")).toMatchObject({ mobility: null, maxSpeedKph: 0, heightM: null, targetClass: "structure" });
    expect(() =>
      unitFromTemplate([
        { platformId: "generic-frigate", count: 1 },
        { platformId: "generic-mbt", count: 1 },
      ]),
    ).toThrow(/all ships or has none/);
  });

  it("makes coastal missile batteries that drive and see from the shore, and fast attack craft that are small and quick", () => {
    const battery = templateUnit("generic-coastal-missile-battery");
    // Seen as its radar vehicle, the most visible part; it has the radar and the launchers' own eyes.
    expect(battery).toMatchObject({ mobility: "wheeled", heightM: null, targetClass: "soft-vehicle", signature: "high" });
    expect(battery.sensors.map((s) => s.name).sort()).toEqual(["Generic surface search radar", "Generic unaided observation"].sort());
    expect(battery.elements[0]!.weapons).toEqual([{ weapon: "generic-coastal-anti-ship-missile", count: 4, load: 1 }]);
    expect(WEAPONS["generic-coastal-anti-ship-missile"]).toMatchObject({ maxRangeM: 180_000, missile: { salvo: 2 } });

    const fac = templateUnit("generic-fac-squadron");
    expect(fac).toMatchObject({ mobility: "sea", maxSpeedKph: 55, heightM: 12, targetClass: "small-boat", signature: "low", fuelRangeKm: null });
    expect(fac.elements[0]!.count).toBe(3);
  });

  it("makes minelayers that carry a counted load of mines, and mine countermeasures groups that clear them", () => {
    expect(WEAPONS["generic-naval-mine"]).toMatchObject({ ratePerMin: 2, roundKg: 750, mine: { dangerWidthM: 60 }, pk: { "surface-ship": 0.5 } });
    const layer = templateUnit("generic-minelayer");
    expect(layer).toMatchObject({ mobility: "sea", maxSpeedKph: 26, heightM: 15 });
    expect(layer.elements[0]!.weapons).toEqual([{ weapon: "generic-naval-mine", count: 2, load: 12 }]);
    expect(layer.elements[0]!.sweepPerHour).toBeUndefined();
    const mcm = templateUnit("generic-mcm-group");
    expect(mcm).toMatchObject({ mobility: "sea", maxSpeedKph: 18, targetClass: "small-boat", signature: "low" });
    expect(mcm.elements[0]).toMatchObject({ count: 2, sweepPerHour: 4, weapons: [] });
    expect(mcm.sensors.find((s) => s.detects.includes("mine"))).toMatchObject({ rangeM: 1000, lineOfSight: false });
  });

  it("weighs land units and makes amphibious groups that carry and land them", () => {
    const group = templateUnit("generic-amphibious-group");
    expect(group).toMatchObject({ mobility: "sea", maxSpeedKph: 28, targetClass: "surface-ship" });
    expect(group.elements[0]).toMatchObject({ count: 2, liftT: 600, landingTPerHour: 250 });
    expect(liftCapacityT(group)).toBe(1200);
    // A mechanised infantry company (14 IFVs, 9 squads) and a tank platoon fit aboard together.
    expect(unitWeightT(templateUnit("generic-mech-infantry-company"))).toBeCloseTo(14 * 28 + 9 * 1.2);
    expect(unitWeightT(templateUnit("generic-tank-platoon"))).toBe(240);
    // Installations and aircraft have no weight: they never embark.
    expect(unitWeightT(templateUnit("generic-supply-depot"))).toBeNull();
    expect(templateUnit("generic-frigate").elements[0]!.liftT).toBeUndefined();
  });

  it("gives each unit its own copy of its weapons, so one unit firing does not empty another", () => {
    const a = templateUnit("generic-armor-company");
    const b = templateUnit("generic-armor-company");
    expect(a.elements[0]!.weapons[0]).not.toBe(b.elements[0]!.weapons[0]);
  });
});

describe("platform profiles", () => {
  it("gives each land platform its movement, signature and sensors", () => {
    expect(platformProfile("generic-mbt")).toEqual({
      name: "Generic main battle tank",
      weapons: [
        { weapon: "generic-tank-gun", count: 1, load: 40 },
        { weapon: "generic-machine-gun", count: 1, load: 500 },
      ],
      mobility: "tracked",
      maxSpeedKph: 60,
      targetClass: "heavy-armor",
      signature: "high",
      sensors: [{ name: "Generic vehicle day/thermal sight", rangeM: 4000, detects: expect.arrayContaining(["heavy-armor", "infantry"]), lineOfSight: true }],
      flight: null,
      fuel: { rangeKm: 450, tonnes: 1.008 },
      cargoT: 0,
      heightM: null,
      sweepPerHour: 0,
      weightT: 60,
      lift: null,
    });
    expect(() => platformProfile("no-such-platform")).toThrow(/no-such-platform/);
  });

  it("refuses a platform that lists a sensor the data does not have", () => {
    const platforms = platformRecords.map((p) => (p.id === "generic-mbt" ? { ...p, sensors: ["missing-sensor"] } : p));
    expect(() => platformProfilesFromRecords({ platforms, sensors: sensorRecords, fuelDensityKgPerL: 0.84 })).toThrow(/missing-sensor/);
  });
});

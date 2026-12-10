import detectionRecords from "@whatifsim/data/detection/generic.json";
import platformRecords from "@whatifsim/data/platforms/generic.json";
import sensorRecords from "@whatifsim/data/sensors/generic.json";
import { describe, expect, it } from "vitest";
import {
  AIR_MODEL,
  COMBAT_MODEL,
  DETECTION_MODEL,
  detectionModelFromRecords,
  platformProfile,
  platformProfilesFromRecords,
  templateUnit,
  unitFromTemplate,
  WEAPONS,
} from "../src/run/simRules";

describe("detection model from the data package", () => {
  it("turns the standard record into plain numbers", () => {
    expect(DETECTION_MODEL.scanSeconds).toBe(30);
    expect(DETECTION_MODEL.memorySeconds).toBe(1800);
    expect(DETECTION_MODEL.signatureFactor).toEqual({ "very-low": 0.4, low: 0.6, medium: 0.8, high: 1, "very-high": 1.2 });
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
    });
    expect(WEAPONS["generic-howitzer"]).toMatchObject({ minRangeM: 3000, maxRangeM: 24000, indirect: true });
  });

  it("turns the standard combat record into plain numbers", () => {
    expect(COMBAT_MODEL).toMatchObject({ intervalSeconds: 15, breakpoint: 0.5, standoff: 0.8, cover: { forest: 0.6, urban: 0.5 } });
  });

  it("turns the standard air record into plain numbers, in seconds", () => {
    expect(AIR_MODEL).toEqual({ cruiseAltitudeM: 5000, turnaroundSeconds: 3600, fuelReserve: 0.2, airborneFireShare: 0.25, airDefenseShare: 0.25 });
    expect(WEAPONS["generic-sam"]).toMatchObject({ minRangeM: 3000, maxRangeM: 40000, indirect: false });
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
    expect(templateUnit("generic-sam-battery")).toMatchObject({ mobility: "wheeled", flight: null });
    expect(() =>
      unitFromTemplate([
        { platformId: "generic-fighter", count: 2 },
        { platformId: "generic-mbt", count: 2 },
      ]),
    ).toThrow(/either all aircraft or all land/);
  });
});

describe("platform profiles", () => {
  it("gives each land platform its movement, signature and sensors", () => {
    expect(platformProfile("generic-mbt")).toEqual({
      name: "Generic main battle tank",
      weapons: [
        { weapon: "generic-tank-gun", count: 1 },
        { weapon: "generic-machine-gun", count: 1 },
      ],
      mobility: "tracked",
      maxSpeedKph: 60,
      targetClass: "heavy-armor",
      signature: "high",
      sensors: [{ name: "Generic vehicle day/thermal sight", rangeM: 4000, detects: expect.arrayContaining(["heavy-armor", "infantry"]), lineOfSight: true }],
      flight: null,
    });
    expect(() => platformProfile("no-such-platform")).toThrow(/no-such-platform/);
  });

  it("refuses a platform that lists a sensor the data does not have", () => {
    const platforms = platformRecords.map((p) => (p.id === "generic-mbt" ? { ...p, sensors: ["missing-sensor"] } : p));
    expect(() => platformProfilesFromRecords({ platforms, sensors: sensorRecords })).toThrow(/missing-sensor/);
  });
});

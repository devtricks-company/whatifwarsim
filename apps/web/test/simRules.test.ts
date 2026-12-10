import detectionRecords from "@whatifsim/data/detection/generic.json";
import platformRecords from "@whatifsim/data/platforms/generic.json";
import sensorRecords from "@whatifsim/data/sensors/generic.json";
import { describe, expect, it } from "vitest";
import { DETECTION_MODEL, detectionModelFromRecords, platformProfile, platformProfilesFromRecords } from "../src/run/simRules";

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

describe("land platform profiles", () => {
  it("gives each land platform its movement, signature and sensors", () => {
    expect(platformProfile("generic-mbt")).toEqual({
      mobility: "tracked",
      maxSpeedKph: 60,
      targetClass: "heavy-armor",
      signature: "high",
      sensors: [{ name: "Generic vehicle day/thermal sight", rangeM: 4000, detects: expect.arrayContaining(["heavy-armor", "infantry"]), lineOfSight: true }],
    });
    expect(() => platformProfile("no-such-platform")).toThrow(/no-such-platform/);
  });

  it("refuses a platform that lists a sensor the data does not have", () => {
    const platforms = platformRecords.map((p) => (p.id === "generic-mbt" ? { ...p, sensors: ["missing-sensor"] } : p));
    expect(() => platformProfilesFromRecords({ platforms, sensors: sensorRecords })).toThrow(/missing-sensor/);
  });
});

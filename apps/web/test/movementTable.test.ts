import records from "@whatifsim/data/mobility/generic.json";
import { describe, expect, it } from "vitest";
import { MOVEMENT_TABLE, movementTableFromRecords } from "../src/run/movementTable";

describe("movement table from the data package", () => {
  it("has rates for every mobility class, with slopes as fractions", () => {
    expect(Object.keys(MOVEMENT_TABLE).sort()).toEqual(["foot", "tracked", "wheeled"]);
    expect(MOVEMENT_TABLE.tracked).toEqual({
      roadKph: 35,
      terrainKph: { open: 20, rough: 10, forest: 6, urban: 10, wetland: 3 },
      maxSlope: 0.6,
    });
    expect(MOVEMENT_TABLE.wheeled.terrainKph.wetland).toBe(0);
  });

  it("refuses data that is missing a mobility class", () => {
    expect(() => movementTableFromRecords(records.filter((r) => r.id !== "foot"))).toThrow(/foot/);
  });

  it("refuses records that do not match the schema", () => {
    const [first, ...rest] = records;
    expect(() => movementTableFromRecords([{ ...first, roadKph: { value: 35 } }, ...rest])).toThrow();
  });
});

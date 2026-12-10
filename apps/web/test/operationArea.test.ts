import { describe, expect, it } from "vitest";
import { createDemoWorld } from "../src/run/demoScenario";
import { MOVEMENT_TABLE } from "../src/run/movementTable";
import { labelMaxDistanceM, operationBBox } from "../src/run/operationArea";

describe("operationBBox", () => {
  it("includes where units have been sent, not only where they start", () => {
    const area = { west: 24, south: 35, east: 25, north: 35.4 };
    const units = createDemoWorld({ grid: null, movement: MOVEMENT_TABLE }, area).units;
    const box = operationBBox(units);
    const recon = units.find((u) => u.id === "a-recon")!;
    expect(box.west).toBeLessThan(recon.position.lon);
    expect(box.east).toBeGreaterThan(recon.orders[0]!.to.lon);
  });

  it("keeps a minimum margin around a single unit", () => {
    const box = operationBBox([{ position: { lon: 10, lat: 50 } }]);
    expect(box.west).toBeCloseTo(9.9);
    expect(box.south).toBeCloseTo(49.9);
    expect(box.east).toBeCloseTo(10.1);
    expect(box.north).toBeCloseTo(50.1);
  });
});

describe("labelMaxDistanceM", () => {
  it("scales with the operation and never drops below 30 km", () => {
    const small = labelMaxDistanceM({ west: 10, south: 50, east: 10.01, north: 50.01 });
    const large = labelMaxDistanceM({ west: 10, south: 50, east: 12, north: 51 });
    expect(small).toBe(30_000);
    expect(large).toBeGreaterThan(500_000);
  });
});

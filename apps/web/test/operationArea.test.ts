import { describe, expect, it } from "vitest";
import { labelMaxDistanceM, operationBBox } from "../src/run/operationArea";
import { createDemoWorld } from "../src/run/demoScenario";

describe("operationBBox", () => {
  it("includes where units are heading, not only where they start", () => {
    const area = { west: 24, south: 35, east: 25, north: 35.4 };
    const units = createDemoWorld(area).units;
    const box = operationBBox(units);
    const attacker = units.find((u) => u.id === "demo-attacker")!;
    expect(box.west).toBeLessThan(attacker.position.lon);
    expect(box.east).toBeGreaterThan(attacker.destination!.lon);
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

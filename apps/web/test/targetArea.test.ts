import { describe, expect, it } from "vitest";
import { deriveTheater, MAX_THEATER_KM, targetAreaFromCorners } from "../src/editor/targetArea";

describe("targetAreaFromCorners", () => {
  it("accepts corners in any order", () => {
    const r = targetAreaFromCorners({ lon: 25.4, lat: 35.05 }, { lon: 24.6, lat: 35.35 });
    expect(r).toEqual({ ok: true, bbox: { west: 24.6, south: 35.05, east: 25.4, north: 35.35 } });
  });

  it("rejects a click (box under 1 km)", () => {
    const r = targetAreaFromCorners({ lon: 25, lat: 35 }, { lon: 25.001, lat: 35.001 });
    expect(r.ok).toBe(false);
  });

  it("rejects a drag across the 180° meridian", () => {
    const r = targetAreaFromCorners({ lon: 179.5, lat: -17 }, { lon: -179.5, lat: -16 });
    expect(r).toEqual({ ok: false, error: expect.stringContaining("180°") });
  });

  it("rejects an area larger than the theater limit", () => {
    const r = targetAreaFromCorners({ lon: 0, lat: 0 }, { lon: 20, lat: 5 });
    expect(r).toEqual({ ok: false, error: expect.stringContaining(`${MAX_THEATER_KM} km`) });
  });
});

describe("deriveTheater", () => {
  const target = { west: 24.6, south: 35.05, east: 25.4, north: 35.35 };

  it("grows the target area by the margin and plans a grid", () => {
    const t = deriveTheater(target, 50);
    expect(t.theater.west).toBeLessThan(target.west);
    expect(t.theater.north).toBeGreaterThan(target.north);
    expect(t.heightKm).toBeCloseTo(33.4 + 100, 0);
    expect(t.plan.cols).toBeGreaterThan(0);
    expect(t.plan.cols).toBeLessThanOrEqual(300);
    expect(t.error).toBeNull();
  });

  it("flags a theater that is too large to bake", () => {
    const big = { west: 10, south: 40, east: 25, north: 50 };
    expect(deriveTheater(big, 300).error).toMatch(/limit/);
  });

  it("flags a theater that reaches the 180° meridian", () => {
    expect(deriveTheater({ west: 179, south: -17, east: 179.5, north: -16 }, 100).error).toMatch(/180°/);
  });
});

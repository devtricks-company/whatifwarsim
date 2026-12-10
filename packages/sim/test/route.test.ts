import { TerrainClass } from "@whatifsim/geo/grid";
import { describe, expect, it } from "vitest";
import { cloneData, createRng, nextFloat, planRoute, slopeField, speedField } from "../src";
import { at, cellOf, ctxWith, makeGrid, samplePath, TEST_TABLE } from "./helpers";

const tracked = { mobility: "tracked", maxSpeedKph: 100 } as const;
const wheeled = { mobility: "wheeled", maxSpeedKph: 100 } as const;
const foot = { mobility: "foot", maxSpeedKph: 100 } as const;

describe("speed field", () => {
  it("uses road speed on roads, land-cover speed off road, and 0 on water", () => {
    const grid = makeGrid(4, 1, {
      terrain: (c) => [TerrainClass.Open, TerrainClass.Forest, TerrainClass.Water, TerrainClass.Water][c]!,
      road: (c) => c === 3,
    });
    expect([...speedField(grid, TEST_TABLE.tracked)]).toEqual([18, 7.2, 0, 36]);
  });

  it("slows off-road movement on slopes and stops it at the profile's limit", () => {
    // A steady 30 % rise west to east: 150 m per 500 m cell.
    const grid = makeGrid(5, 3, { elevation: (c) => 150 * c });
    expect(slopeField(grid)[7]).toBeCloseTo(0.3, 12);
    expect(speedField(grid, TEST_TABLE.tracked)[7]).toBeCloseTo(18 * (1 - 0.3 / 0.6), 12);
    expect(speedField(grid, TEST_TABLE.wheeled)[7]).toBe(0);
  });

  it("does not treat the sea floor beside a coast as a slope", () => {
    const grid = makeGrid(3, 1, { terrain: (c) => (c === 0 ? TerrainClass.Water : TerrainClass.Open), elevation: (c) => (c === 0 ? -800 : 10) });
    expect(slopeField(grid)[1]).toBe(0);
  });
});

describe("route planning", () => {
  it("goes in a straight line over open ground", () => {
    const grid = makeGrid(20, 10);
    const plan = planRoute(ctxWith(grid), tracked, at(grid, 2, 5), at(grid, 17, 5));
    expect(plan).toEqual({ path: [at(grid, 2, 5), at(grid, 17, 5)], blocked: false });
  });

  it("goes around water through the only gap", () => {
    const grid = makeGrid(20, 10, { terrain: (c, r) => (c === 10 && r < 9 ? TerrainClass.Water : TerrainClass.Open) });
    const plan = planRoute(ctxWith(grid), tracked, at(grid, 2, 2), at(grid, 17, 2));
    expect(plan.blocked).toBe(false);
    const cells = samplePath(plan.path).map((p) => cellOf(grid, p));
    expect(cells.every(({ col, row }) => grid.terrain[row * grid.cols + col] !== TerrainClass.Water)).toBe(true);
    expect(cells.some(({ col, row }) => col === 10 && row === 9)).toBe(true);
  });

  it("takes a road detour when it is faster, and the direct way when it is not", () => {
    // Road: north along column 2, east along row 0, south along column 18.
    const grid = makeGrid(21, 11, { road: (c, r) => r === 0 || ((c === 2 || c === 18) && r <= 5) });
    const from = at(grid, 2, 5);
    const to = at(grid, 18, 5);
    const byTrack = planRoute(ctxWith(grid), tracked, from, to);
    expect(Math.min(...samplePath(byTrack.path).map((p) => cellOf(grid, p).row))).toBe(0);
    // On foot the road is no faster than open ground.
    expect(planRoute(ctxWith(grid), foot, from, to).path).toEqual([from, to]);
  });

  it("keeps wheeled units off a slope that tracked units can climb", () => {
    // A ridge along columns 10–12 from row 0 to row 15; its flanks have a 40 % slope.
    const ridge = [200, 400, 200];
    const grid = makeGrid(30, 20, { elevation: (c, r) => (r <= 15 && c >= 10 && c <= 12 ? ridge[c - 10]! : 0) });
    const from = at(grid, 5, 5);
    const to = at(grid, 16, 5);
    const crossing = (path: ReturnType<typeof planRoute>["path"]) =>
      samplePath(path)
        .map((p) => cellOf(grid, p))
        .filter((c) => c.col === 11)
        .map((c) => c.row);
    expect(Math.min(...crossing(planRoute(ctxWith(grid), wheeled, from, to).path))).toBeGreaterThanOrEqual(17);
    expect(crossing(planRoute(ctxWith(grid), tracked, from, to).path)).toEqual(expect.arrayContaining([5]));
  });

  it("crosses a river only at a bridge", () => {
    const grid = makeGrid(20, 12, { terrain: (c) => (c === 10 ? TerrainClass.Water : TerrainClass.Open), road: (c, r) => c === 10 && r === 8 });
    const plan = planRoute(ctxWith(grid), tracked, at(grid, 3, 2), at(grid, 17, 2));
    expect(plan.blocked).toBe(false);
    const river = samplePath(plan.path)
      .map((p) => cellOf(grid, p))
      .filter((c) => c.col === 10);
    expect(river.length).toBeGreaterThan(0);
    expect(river.every((c) => c.row === 8)).toBe(true);
  });

  it("stops at the closest reachable cell when the destination is cut off", () => {
    // Land cell (15, 5) ringed by water.
    const ring = (c: number, r: number) => c >= 13 && c <= 17 && r >= 3 && r <= 7 && !(c === 15 && r === 5);
    const grid = makeGrid(20, 10, { terrain: (c, r) => (ring(c, r) ? TerrainClass.Water : TerrainClass.Open) });
    const plan = planRoute(ctxWith(grid), tracked, at(grid, 3, 5), at(grid, 15, 5));
    expect(plan.blocked).toBe(true);
    expect(plan.path.at(-1)).toEqual(at(grid, 12, 5));
  });

  it("stops at the coast when sent out to sea", () => {
    const grid = makeGrid(20, 10, { terrain: (c) => (c >= 15 ? TerrainClass.Water : TerrainClass.Open) });
    const plan = planRoute(ctxWith(grid), tracked, at(grid, 3, 5), at(grid, 18, 5));
    expect(plan.blocked).toBe(true);
    expect(plan.path.at(-1)).toEqual(at(grid, 14, 5));
  });

  it("goes in a straight line without a grid or outside it", () => {
    const grid = makeGrid(10, 10);
    const outside = { lon: grid.bbox.east + 1, lat: 0.01 };
    expect(planRoute(ctxWith(null), tracked, at(grid, 1, 1), at(grid, 8, 8)).path).toEqual([at(grid, 1, 1), at(grid, 8, 8)]);
    expect(planRoute(ctxWith(grid), tracked, at(grid, 1, 1), outside).path).toEqual([at(grid, 1, 1), outside]);
  });

  it("finds the same route every time, cached or not", () => {
    const grid = randomGrid(80, 60, 7);
    const from = at(grid, 1, 1);
    const to = at(grid, 78, 58);
    const first = planRoute(ctxWith(grid), tracked, from, to);
    const again = planRoute(ctxWith(grid), tracked, from, to);
    const fresh = planRoute(ctxWith(cloneData(grid)), tracked, from, to);
    expect(first.path.length).toBeGreaterThan(2);
    expect(again).toEqual(first);
    expect(fresh).toEqual(first);
  });

  it("plans across the largest grid (300 × 300) quickly", () => {
    const grid = randomGrid(300, 300, 3);
    const ctx = ctxWith(grid);
    speedField(grid, TEST_TABLE.wheeled); // per-grid setup is done once per run, not per route
    const started = Date.now();
    const plan = planRoute(ctx, wheeled, at(grid, 0, 0), at(grid, 299, 299));
    const ms = Date.now() - started;
    expect(plan.path.length).toBeGreaterThan(2);
    expect(ms).toBeLessThan(250);
  });
});

/** Open ground with patches of forest, wetland, rough ground, lakes and a few roads, from a seed. */
function randomGrid(cols: number, rows: number, seed: number) {
  const rng = createRng(seed);
  const terrain: TerrainClass[] = [];
  for (let i = 0; i < cols * rows; i++) {
    const x = nextFloat(rng);
    terrain.push(x < 0.08 ? TerrainClass.Water : x < 0.25 ? TerrainClass.Forest : x < 0.3 ? TerrainClass.Wetland : x < 0.38 ? TerrainClass.Rough : TerrainClass.Open);
  }
  // Keep the corners on land so the start and end are passable.
  return makeGrid(cols, rows, {
    terrain: (c, r) => ((c < 2 && r < 2) || (c >= cols - 2 && r >= rows - 2) ? TerrainClass.Open : terrain[r * cols + c]!),
    road: (c, r) => r % 37 === 5 || c % 41 === 9,
    elevation: (c, r) => 40 * Math.sin(c / 9) + 30 * Math.cos(r / 7),
  });
}

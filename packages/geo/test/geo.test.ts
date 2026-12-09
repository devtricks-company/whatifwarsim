import { describe, expect, it } from "vitest";
import {
  bboxFromPoints,
  bboxSizeKm,
  cellCenter,
  cellIndexAt,
  decodeTerrarium,
  decodeTerrariumPixels,
  expandBBoxKm,
  haversineKm,
  lonLatToTile,
  planGrid,
  tileBBox,
  tilesForBBox,
  tileUrl,
} from "../src";

describe("distances and boxes", () => {
  it("one degree of latitude is about 111 km", () => {
    expect(haversineKm({ lon: 0, lat: 0 }, { lon: 0, lat: 1 })).toBeCloseTo(111.19, 1);
  });

  it("builds a box from points", () => {
    expect(bboxFromPoints([{ lon: 1, lat: 5 }, { lon: -2, lat: 3 }, { lon: 4, lat: -1 }])).toEqual({ west: -2, south: -1, east: 4, north: 5 });
  });

  it("expanding a box by 10 km grows each side by about 10 km", () => {
    const box = { west: 10, south: 20, east: 10.5, north: 20.5 };
    const before = bboxSizeKm(box);
    const after = bboxSizeKm(expandBBoxKm(box, 10));
    expect(after.heightKm - before.heightKm).toBeCloseTo(20, 0);
    expect(after.widthKm - before.widthKm).toBeCloseTo(20, 0);
  });
});

describe("tiles", () => {
  it("finds known tiles", () => {
    expect(lonLatToTile(0.1, 0.1, 1)).toEqual({ x: 1, y: 0, z: 1 });
    expect(lonLatToTile(-0.1, -0.1, 1)).toEqual({ x: 0, y: 1, z: 1 });
    expect(lonLatToTile(180, -90, 3)).toEqual({ x: 7, y: 7, z: 3 });
  });

  it("tile 0/0/0 covers the whole mercator world", () => {
    const b = tileBBox({ x: 0, y: 0, z: 0 });
    expect(b.west).toBe(-180);
    expect(b.east).toBe(180);
    expect(b.north).toBeCloseTo(85.0511, 3);
  });

  it("covers a box with a contiguous block of tiles", () => {
    const tiles = tilesForBBox({ west: 10, south: 20, east: 11, north: 21 }, 10);
    const xs = new Set(tiles.map((t) => t.x));
    const ys = new Set(tiles.map((t) => t.y));
    expect(tiles.length).toBe(xs.size * ys.size);
    expect(xs.size).toBeGreaterThanOrEqual(3);
  });

  it("fills URL templates", () => {
    expect(tileUrl("https://t/{z}/{x}/{y}.png", { x: 3, y: 4, z: 5 })).toBe("https://t/5/3/4.png");
  });
});

describe("terrarium", () => {
  it("decodes elevation", () => {
    expect(decodeTerrarium(128, 0, 0)).toBe(0);
    expect(decodeTerrarium(0, 0, 0)).toBe(-32768);
    expect(decodeTerrarium(129, 2, 128)).toBe(258.5);
  });

  it("decodes RGBA buffers", () => {
    const px = decodeTerrariumPixels([128, 0, 0, 255, 129, 0, 0, 255], 2, 1);
    expect(Array.from(px)).toEqual([0, 256]);
  });
});

describe("grid", () => {
  const box = { west: 10, south: 20, east: 10.5, north: 20.5 };

  it("uses the target cell size when the grid is small enough", () => {
    const plan = planGrid(box, { targetCellM: 500 });
    expect(plan.cellSizeM).toBe(500);
    expect(plan.cols).toBeGreaterThan(100);
  });

  it("coarsens cells to respect the maximum grid size", () => {
    const plan = planGrid({ west: 0, south: 0, east: 5, north: 5 }, { targetCellM: 250, maxCells: 300 });
    expect(Math.max(plan.cols, plan.rows)).toBeLessThanOrEqual(300);
    expect(plan.cellSizeM).toBeGreaterThan(250);
  });

  it("maps between cells and coordinates", () => {
    const grid = { bbox: box, cols: 10, rows: 10 };
    const c = cellCenter(grid, 3, 7);
    expect(cellIndexAt(grid, c)).toBe(7 * 10 + 3);
    expect(cellIndexAt(grid, { lon: 0, lat: 0 })).toBe(-1);
    expect(cellIndexAt(grid, { lon: box.east, lat: box.south })).toBe(99);
  });
});

import { describe, expect, it } from "vitest";
import {
  BakeCancelledError,
  bakeTheater,
  cellCenter,
  chooseElevationZoom,
  chooseVectorZoom,
  classifyFeature,
  countTilesForBBox,
  decodeVectorTile,
  ElevationMosaic,
  GridRasterizer,
  latToTileY,
  lonToTileX,
  planGrid,
  raiseCoastalLand,
  summarizeGrid,
  TerrainClass,
  tileBBox,
  tileYToLat,
  type BakeIO,
  type BakeProgress,
  type BBox,
  type DecodedImage,
} from "../src";
import { encodeTile, TEST_EXTENT } from "./mvtEncode";

const CRETE: BBox = { west: 23.9, south: 34.6, east: 26.4, north: 35.8 };

describe("zoom choice", () => {
  it("picks pixels no larger than half a cell, within the tile budget", () => {
    const z = chooseElevationZoom(CRETE, 750, { maxZoom: 15, maxTiles: 64 });
    const mPerPx = (156_543.03 * Math.cos((35.2 * Math.PI) / 180)) / 2 ** z;
    expect(mPerPx).toBeLessThanOrEqual(375);
    expect(mPerPx * 2).toBeGreaterThan(375); // one zoom lower would be too coarse
    expect(countTilesForBBox(CRETE, z)).toBeLessThanOrEqual(64);
  });

  it("lowers the zoom to stay within the tile budget", () => {
    const z = chooseElevationZoom(CRETE, 10, { maxZoom: 15, maxTiles: 16 });
    expect(countTilesForBBox(CRETE, z)).toBeLessThanOrEqual(16);
    expect(countTilesForBBox(CRETE, z + 1)).toBeGreaterThan(16);
  });

  it("uses one zoom more for vector tiles, capped by the source", () => {
    expect(chooseVectorZoom(CRETE, 8, { maxZoom: 14, maxTiles: 64 })).toBe(9);
    expect(chooseVectorZoom({ west: 25, south: 35, east: 25.01, north: 35.01 }, 15, { maxZoom: 14, maxTiles: 64 })).toBe(14);
  });
});

/** A height field that is linear in global pixel coordinates, so bilinear sampling is exact. */
const heightAtPixel = (gx: number, gy: number) => 0.2 * gx - 0.1 * gy;

function terrariumTile(z: number, x: number, y: number, size = 256): DecodedImage {
  const data = new Uint8ClampedArray(size * size * 4);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) {
      const v = heightAtPixel(x * size + col, y * size + row) + 32768;
      const i = (row * size + col) * 4;
      data[i] = Math.floor(v / 256);
      data[i + 1] = Math.floor(v) % 256;
      data[i + 2] = Math.round((v - Math.floor(v)) * 256);
      data[i + 3] = 255;
    }
  }
  void z;
  return { width: size, height: size, data };
}

describe("ElevationMosaic", () => {
  it("stitches tiles and samples bilinearly", () => {
    const z = 8;
    const mosaic = new ElevationMosaic(CRETE, z);
    for (let ty = 0; ty < mosaic.tilesY; ty++) {
      for (let tx = 0; tx < mosaic.tilesX; tx++) {
        const t = { z, x: mosaic.x0 + tx, y: mosaic.y0 + ty };
        const img = terrariumTile(z, t.x, t.y);
        const heights = new Float32Array(256 * 256);
        for (let i = 0; i < heights.length; i++) heights[i] = img.data[i * 4]! * 256 + img.data[i * 4 + 1]! + img.data[i * 4 + 2]! / 256 - 32768;
        mosaic.setTile(t, heights, 256);
      }
    }
    for (const p of [
      { lon: 24.1, lat: 35.5 },
      { lon: 25.0, lat: 35.0 },
      { lon: 26.2, lat: 34.7 },
    ]) {
      const gx = lonToTileX(p.lon, z) * 256 - 0.5;
      const gy = latToTileY(p.lat, z) * 256 - 0.5;
      expect(mosaic.sample(p.lon, p.lat)).toBeCloseTo(heightAtPixel(gx, gy), 1);
    }
  });

  it("rejects tiles of the wrong zoom or size", () => {
    const mosaic = new ElevationMosaic(CRETE, 8);
    expect(() => mosaic.setTile({ z: 9, x: 0, y: 0 }, new Float32Array(256 * 256), 256)).toThrow(/zoom/);
    expect(() => mosaic.setTile({ z: 8, x: mosaic.x0, y: mosaic.y0 }, new Float32Array(512 * 512), 512)).toThrow(/px/);
  });
});

describe("classifyFeature", () => {
  it("maps OpenMapTiles classes", () => {
    expect(classifyFeature("water", "ocean", "polygon")).toEqual({ terrain: TerrainClass.Water });
    expect(classifyFeature("water", "swimming_pool", "polygon")).toBeNull();
    expect(classifyFeature("landcover", "wood", "polygon")).toEqual({ terrain: TerrainClass.Forest });
    expect(classifyFeature("landcover", "grass", "polygon")).toBeNull();
    expect(classifyFeature("landuse", "residential", "polygon")).toEqual({ terrain: TerrainClass.Urban });
    expect(classifyFeature("transportation", "primary", "line")).toEqual({ road: true });
    expect(classifyFeature("transportation", "path", "line")).toBeNull();
  });
});

describe("GridRasterizer", () => {
  // 10 × 10 grid over a 1° box: cell (c, r) centre = (c + 0.5) / 10 east, (r + 0.5) / 10 south of the corner.
  const box: BBox = { west: 0, south: 0, east: 1, north: 1 };
  const ring = (w: number, s: number, e: number, n: number) => [
    { lon: w, lat: s },
    { lon: e, lat: s },
    { lon: e, lat: n },
    { lon: w, lat: n },
  ];

  it("fills cells whose centres are inside a polygon, leaving holes", () => {
    const r = new GridRasterizer(box, 10, 10);
    r.fillPolygon([ring(0.2, 0.2, 0.8, 0.8), ring(0.4, 0.4, 0.6, 0.6)], TerrainClass.Forest);
    const at = (c: number, row: number) => r.terrain[row * 10 + c];
    expect(at(2, 2)).toBe(TerrainClass.Forest); // centre (0.25, 0.75)
    expect(at(7, 7)).toBe(TerrainClass.Forest);
    expect(at(1, 2)).toBe(TerrainClass.Open);
    expect(at(8, 5)).toBe(TerrainClass.Open);
    expect(at(4, 4)).toBe(TerrainClass.Open); // hole
    expect(r.terrain.filter((t) => t === TerrainClass.Forest)).toHaveLength(36 - 4);
  });

  it("lets higher-priority terrain win regardless of order", () => {
    const a = new GridRasterizer(box, 10, 10);
    a.fillPolygon([ring(0, 0, 1, 1)], TerrainClass.Water);
    a.fillPolygon([ring(0, 0, 1, 1)], TerrainClass.Forest);
    const b = new GridRasterizer(box, 10, 10);
    b.fillPolygon([ring(0, 0, 1, 1)], TerrainClass.Forest);
    b.fillPolygon([ring(0, 0, 1, 1)], TerrainClass.Water);
    expect(a.terrain).toEqual(b.terrain);
    expect(new Set(a.terrain)).toEqual(new Set([TerrainClass.Water]));
  });

  it("marks every cell a road passes through", () => {
    const r = new GridRasterizer(box, 10, 10);
    r.drawRoad([
      { lon: 0.05, lat: 0.95 },
      { lon: 0.95, lat: 0.05 },
    ]); // NW → SE diagonal, exactly through cell corners
    for (let i = 0; i < 10; i++) expect(r.road[i * 10 + i]).toBe(1);
    // Corners are crossed as a 4-connected staircase (one extra cell per corner), so units moving cell to cell can follow it.
    expect(r.road.reduce((s, v) => s + v, 0)).toBe(10 + 9);
    for (let i = 0; i < 9; i++) expect(r.road[i * 10 + i + 1]! + r.road[(i + 1) * 10 + i]!).toBe(1);

    const h = new GridRasterizer(box, 10, 10);
    h.drawRoad([
      { lon: -0.5, lat: 0.55 },
      { lon: 1.5, lat: 0.55 },
    ]); // crosses the whole grid, clipped at the edges
    for (let c = 0; c < 10; c++) expect(h.road[4 * 10 + c]).toBe(1);
    expect(h.road.reduce((s, v) => s + v, 0)).toBe(10);
  });
});

describe("raiseCoastalLand", () => {
  const W = TerrainClass.Water;
  const L = TerrainClass.Open;

  it("lifts coastal land that sampled sea floor, but not above its inland neighbours", () => {
    // Water in column 0; column 1 is the coast; columns 2–3 are inland.
    const terrain = [W, L, L, L, W, L, L, L, W, L, L, L];
    const elevation = [-500, -150, 20, 40, -600, 5, 30, 50, -700, -40, -10, 60];
    expect(raiseCoastalLand(elevation, terrain, 4, 3)).toBe(2);
    expect(elevation).toEqual([-500, 0, 20, 40, -600, 5, 30, 50, -700, -10, -10, 60]);
  });

  it("raises a coastal cell with no inland neighbour to sea level", () => {
    const elevation = [-100, -50, -100];
    raiseCoastalLand(elevation, [W, L, W], 3, 1);
    expect(elevation).toEqual([-100, 0, -100]);
  });

  it("keeps real depressions below sea level", () => {
    // A Dead Sea-like shore: lake surface and land around it all far below sea level.
    const elevation = [-415, -430, -380, -415, -400, -300];
    raiseCoastalLand(elevation, [W, L, L, W, L, L], 3, 2);
    expect(elevation).toEqual([-415, -380, -380, -415, -380, -300]);
  });
});

describe("decodeVectorTile", () => {
  it("decodes kept layers into lon/lat and drops the rest", () => {
    const tile = { z: 10, x: 580, y: 403 };
    const bytes = encodeTile({
      water: [{ type: 3, cls: "ocean", parts: [[[0, 0], [TEST_EXTENT, 0], [TEST_EXTENT, TEST_EXTENT], [0, TEST_EXTENT]]] }],
      transportation: [
        { type: 2, cls: "primary", parts: [[[0, 2048], [TEST_EXTENT, 2048]]] },
        { type: 2, cls: "path", parts: [[[0, 0], [10, 10]]] },
      ],
      building: [{ type: 3, cls: "", parts: [[[0, 0], [1, 0], [1, 1]]] }],
    });
    const features = decodeVectorTile(bytes, tile);
    expect(features.map((f) => `${f.layer}:${f.cls}`)).toEqual(["water:ocean", "transportation:primary"]);
    const tb = tileBBox(tile);
    const water = features[0]!;
    if (water.kind !== "polygon") throw new Error("expected a polygon");
    expect(water.rings[0]![0]!.lon).toBeCloseTo(tb.west, 9);
    expect(water.rings[0]![0]!.lat).toBeCloseTo(tb.north, 9);
    const road = features[1]!;
    if (road.kind !== "line") throw new Error("expected a line");
    expect(road.lines[0]![0]!.lat).toBeCloseTo(tileYToLat(tile.y + 0.5, tile.z), 9);
  });
});

describe("bakeTheater", () => {
  const theater: BBox = { west: 24.6, south: 35.05, east: 25.4, north: 35.35 };
  const plan = planGrid(theater);

  /** Every vector tile: water on its west half, wood everywhere, a primary road along its middle latitude. */
  const vectorTile = encodeTile({
    water: [{ type: 3, cls: "lake", parts: [[[0, 0], [TEST_EXTENT / 2, 0], [TEST_EXTENT / 2, TEST_EXTENT], [0, TEST_EXTENT]]] }],
    landcover: [{ type: 3, cls: "wood", parts: [[[0, 0], [TEST_EXTENT, 0], [TEST_EXTENT, TEST_EXTENT], [0, TEST_EXTENT]]] }],
    transportation: [{ type: 2, cls: "primary", parts: [[[0, TEST_EXTENT / 2], [TEST_EXTENT, TEST_EXTENT / 2]]] }],
  });

  function fakeIO(): BakeIO & { requests: string[] } {
    const requests: string[] = [];
    return {
      requests,
      async fetchJson(url) {
        requests.push(url);
        return { tiles: ["vec://{z}/{x}/{y}"], maxzoom: 14 };
      },
      async fetchBytes(url) {
        requests.push(url);
        if (url.startsWith("vec://")) return vectorTile;
        const [z, x, y] = url.replace("elev://", "").split("/").map(Number) as [number, number, number];
        return new Uint8Array([z, x >> 8, x & 255, y >> 8, y & 255]);
      },
      async decodePng(bytes) {
        return terrariumTile(bytes[0]!, (bytes[1]! << 8) | bytes[2]!, (bytes[3]! << 8) | bytes[4]!);
      },
    };
  }

  it("produces a complete grid from elevation and vector tiles", async () => {
    const io = fakeIO();
    const progress: BakeProgress[] = [];
    const grid = await bakeTheater(theater, plan, io, { elevationTileUrl: "elev://{z}/{x}/{y}", onProgress: (p) => progress.push(p) });

    expect(grid.cols * grid.rows).toBe(plan.cols * plan.rows);
    expect(grid.elevation).toHaveLength(grid.cols * grid.rows);
    expect(grid.attribution.length).toBe(2);
    expect(progress.at(-1)).toEqual(expect.objectContaining({ phase: "map data", done: progress.at(-1)!.total }));

    const vecZ = Number(io.requests.find((u) => u.startsWith("vec://"))!.split("/")[2]);
    const elevZ = Number(io.requests.find((u) => u.startsWith("elev://"))!.split("/")[2]);
    let checked = 0;
    for (let row = 0; row < grid.rows; row++) {
      for (let col = 0; col < grid.cols; col++) {
        const i = row * grid.cols + col;
        const c = cellCenter(grid, col, row);
        // Terrain: west half of each vector tile is water (outranks wood), east half forest.
        const fx = lonToTileX(c.lon, vecZ) % 1;
        if (Math.abs(fx - 0.5) > 0.01 && fx > 0.01 && fx < 0.99) {
          expect(grid.terrain[i]).toBe(fx < 0.5 ? TerrainClass.Water : TerrainClass.Forest);
          checked++;
        }
        // Elevation: bilinear sample of the synthetic field, rounded to metres.
        const gx = lonToTileX(c.lon, elevZ) * 256 - 0.5;
        const gy = latToTileY(c.lat, elevZ) * 256 - 0.5;
        expect(Math.abs(grid.elevation[i]! - heightAtPixel(gx, gy))).toBeLessThanOrEqual(0.51);
      }
    }
    expect(checked).toBeGreaterThan(grid.cols * grid.rows * 0.9);

    // Roads: the row containing each tile's middle latitude is road along its whole width.
    const tileRows = new Set(io.requests.filter((u) => u.startsWith("vec://")).map((u) => Number(u.split("/")[4])));
    let roadRows = 0;
    for (const ty of tileRows) {
      const lat = tileYToLat(ty + 0.5, vecZ);
      const row = Math.floor(((theater.north - lat) / (theater.north - theater.south)) * grid.rows);
      if (row < 0 || row >= grid.rows) continue;
      roadRows++;
      for (let col = 0; col < grid.cols; col++) expect(grid.road[row * grid.cols + col]).toBe(1);
    }
    expect(roadRows).toBeGreaterThan(0);

    const summary = summarizeGrid(grid);
    expect(summary.share.Water + summary.share.Forest).toBeCloseTo(1, 9);
    expect(summary.roadCells).toBe(roadRows * grid.cols);
  });

  it("gives the same grid whatever order tiles arrive in", async () => {
    const a = await bakeTheater(theater, plan, fakeIO(), { elevationTileUrl: "elev://{z}/{x}/{y}", concurrency: 1 });
    const slowFirst = fakeIO();
    const fetchBytes = slowFirst.fetchBytes;
    let n = 0;
    slowFirst.fetchBytes = async (url) => {
      // Uneven delays (in microtask turns) so tiles complete out of order.
      const delay = ((n++ * 7) % 5) * 3;
      for (let k = 0; k < delay; k++) await Promise.resolve();
      return fetchBytes(url);
    };
    const b = await bakeTheater(theater, plan, slowFirst, { elevationTileUrl: "elev://{z}/{x}/{y}", concurrency: 6 });
    expect(b).toEqual(a);
  });

  it("stops when cancelled", async () => {
    await expect(bakeTheater(theater, plan, fakeIO(), { signal: { aborted: true } })).rejects.toBeInstanceOf(BakeCancelledError);
  });

  it("names the tile that failed", async () => {
    const io = fakeIO();
    io.fetchBytes = async (url) => {
      throw new Error(`HTTP 503 for ${url}`);
    };
    await expect(bakeTheater(theater, plan, io, { elevationTileUrl: "elev://{z}/{x}/{y}" })).rejects.toThrow(/Could not load elevation tile \d+\/\d+\/\d+: HTTP 503/);
  });
});

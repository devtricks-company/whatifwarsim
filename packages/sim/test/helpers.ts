import { cellCenter, cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo/grid";
import type { DetectionModel, GeoPoint, MovementTable, SensorSpec, SimContext, UnitSpec } from "../src";

/** Round numbers: 36 km/h = 10 m/s, 18 = 5 m/s, 7.2 = 2 m/s, 3.6 = 1 m/s. */
export const TEST_TABLE: MovementTable = {
  tracked: { roadKph: 36, terrainKph: { open: 18, rough: 9, forest: 7.2, urban: 9, wetland: 3.6 }, maxSlope: 0.6 },
  wheeled: { roadKph: 54, terrainKph: { open: 18, rough: 7.2, forest: 3.6, urban: 18, wetland: 0 }, maxSlope: 0.3 },
  foot: { roadKph: 3.6, terrainKph: { open: 3.6, rough: 1.8, forest: 1.8, urban: 3.6, wetland: 1.8 }, maxSlope: 1 },
};

export const TEST_DETECTION: DetectionModel = {
  scanSeconds: 30,
  memorySeconds: 600,
  signatureFactor: { "very-low": 0.4, low: 0.6, medium: 0.8, high: 1, "very-high": 1.2 },
  concealment: { open: 1, rough: 1, forest: 0.5, urban: 0.5, wetland: 1 },
  clutterHeightM: { open: 0, rough: 0, forest: 15, urban: 10, wetland: 0 },
  observerHeightM: 3,
  targetHeightM: 2.5,
};

/** 4 km optics that see ground units. */
export const OPTICS: SensorSpec = { name: "optics", rangeM: 4000, detects: ["infantry", "light-armor", "heavy-armor"], lineOfSight: true };

/** Metres per degree of latitude (and of longitude at the equator) on the engine's sphere. */
const M_PER_DEG = 111_194.93;

export interface GridOptions {
  cellSizeM?: number;
  terrain?: (col: number, row: number) => TerrainClass;
  road?: (col: number, row: number) => boolean;
  elevation?: (col: number, row: number) => number;
}

/** A synthetic grid on the equator, so cells are squares of `cellSizeM` (default 500 m). Row 0 is the north edge. */
export function makeGrid(cols: number, rows: number, { cellSizeM = 500, terrain, road, elevation }: GridOptions = {}): TheaterGrid {
  const d = cellSizeM / M_PER_DEG;
  const cells = (fn: (c: number, r: number) => number) => Array.from({ length: cols * rows }, (_, i) => fn(i % cols, Math.floor(i / cols)));
  return {
    bbox: { west: 0, south: 0, east: cols * d, north: rows * d },
    cols,
    rows,
    cellSizeM,
    terrain: cells((c, r) => terrain?.(c, r) ?? TerrainClass.Open) as TerrainClass[],
    road: cells((c, r) => (road?.(c, r) ? 1 : 0)),
    elevation: cells((c, r) => elevation?.(c, r) ?? 0),
    attribution: [],
  };
}

export function ctxWith(grid: TheaterGrid | null, detection: DetectionModel = TEST_DETECTION): SimContext {
  return { grid, movement: TEST_TABLE, detection };
}

export function at(grid: TheaterGrid, col: number, row: number): GeoPoint {
  const c = cellCenter(grid, col, row);
  return { lon: c.lon, lat: c.lat };
}

export function cellOf(grid: TheaterGrid, p: GeoPoint): { col: number; row: number } {
  const i = cellIndexAt(grid, p);
  return { col: i % grid.cols, row: Math.floor(i / grid.cols) };
}

/** Points every ~20 m along a path, for checking which cells it crosses. */
export function samplePath(path: readonly GeoPoint[], stepsPerSegment = 200): GeoPoint[] {
  const out: GeoPoint[] = [];
  for (let k = 0; k + 1 < path.length; k++) {
    const a = path[k]!;
    const b = path[k + 1]!;
    for (let s = 0; s < stepsPerSegment; s++) {
      // Offset by half a step so samples never land exactly on a cell corner.
      const f = (s + 0.5) / stepsPerSegment;
      out.push({ lon: a.lon + (b.lon - a.lon) * f, lat: a.lat + (b.lat - a.lat) * f });
    }
  }
  return out;
}

export function landUnit(id: string, position: GeoPoint, extra: Partial<UnitSpec> = {}): UnitSpec {
  return { id, side: "attacker", name: id, position, mobility: "tracked", maxSpeedKph: 100, targetClass: "heavy-armor", signature: "high", sensors: [], ...extra };
}

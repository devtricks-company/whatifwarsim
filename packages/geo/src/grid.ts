import { bboxSizeKm, type BBox, type LonLat } from "./bbox";

/** Land-cover class of a grid cell. Stored as small integers. */
export const TerrainClass = {
  Water: 0,
  Open: 1,
  Forest: 2,
  Urban: 3,
  Wetland: 4,
  Rough: 5,
} as const;
export type TerrainClass = (typeof TerrainClass)[keyof typeof TerrainClass];

/**
 * The baked simulation grid for a theater. Row-major, origin at the north-west
 * corner. Plain arrays so the whole grid stays JSON-serialisable.
 */
export interface TheaterGrid {
  bbox: BBox;
  cols: number;
  rows: number;
  /** Approximate edge length of a cell, metres. */
  cellSizeM: number;
  /** Metres above sea level, length cols × rows. */
  elevation: number[];
  /** TerrainClass per cell, length cols × rows. */
  terrain: TerrainClass[];
  /** 1 if the cell contains a usable road, else 0. */
  road: number[];
  /** Attribution for every data source used. */
  attribution: string[];
}

export interface GridPlan {
  cols: number;
  rows: number;
  cellSizeM: number;
}

export interface PlanGridOptions {
  /** Preferred cell size. Default 500 m. */
  targetCellM?: number;
  /** Maximum cells along either axis. Default 300. */
  maxCells?: number;
}

/** Choose grid dimensions for a box: the target cell size, coarsened if the grid would get too large. */
export function planGrid(bbox: BBox, { targetCellM = 500, maxCells = 300 }: PlanGridOptions = {}): GridPlan {
  const { widthKm, heightKm } = bboxSizeKm(bbox);
  const widthM = widthKm * 1000;
  const heightM = heightKm * 1000;
  const cellSizeM = Math.max(targetCellM, Math.max(widthM, heightM) / maxCells);
  return {
    cols: Math.max(1, Math.ceil(widthM / cellSizeM)),
    rows: Math.max(1, Math.ceil(heightM / cellSizeM)),
    cellSizeM,
  };
}

/** Lon/lat of the centre of a cell. */
export function cellCenter(grid: Pick<TheaterGrid, "bbox" | "cols" | "rows">, col: number, row: number): LonLat {
  const { bbox, cols, rows } = grid;
  return {
    lon: bbox.west + ((col + 0.5) / cols) * (bbox.east - bbox.west),
    lat: bbox.north - ((row + 0.5) / rows) * (bbox.north - bbox.south),
  };
}

/** Index into the grid arrays for a lon/lat, or -1 if outside the theater. */
export function cellIndexAt(grid: Pick<TheaterGrid, "bbox" | "cols" | "rows">, p: LonLat): number {
  const { bbox, cols, rows } = grid;
  if (p.lon < bbox.west || p.lon > bbox.east || p.lat < bbox.south || p.lat > bbox.north) return -1;
  const col = Math.min(cols - 1, Math.floor(((p.lon - bbox.west) / (bbox.east - bbox.west)) * cols));
  const row = Math.min(rows - 1, Math.floor(((bbox.north - p.lat) / (bbox.north - bbox.south)) * rows));
  return row * cols + col;
}

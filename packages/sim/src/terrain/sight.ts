import { cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo/grid";
import { EARTH_RADIUS_M } from "../core/geo";
import type { GeoPoint, TerrainKey } from "../core/types";
import { terrainKeyOf } from "./speed";

/** Standard atmospheric refraction bends sight lines as if the Earth were 4/3 as large. */
const EFFECTIVE_EARTH_RADIUS_M = (4 / 3) * EARTH_RADIUS_M;

/**
 * Whether a sight line from `from` (eyes `fromHeightM` above the ground) to `to`
 * (`toHeightM` above the ground) is clear over the baked grid.
 *
 * The line is checked every half cell against the ground plus the cover in
 * that cell (`clutterHeightM`: forest, buildings) plus the Earth's curvature.
 * The observer's and target's own cells do not block: cover around the target
 * is handled as concealment instead. Water counts as flat at sea level.
 *
 * Without a grid, or when either point is outside it, the sight line is clear.
 * Only + − × ÷ and √ are used, so every machine gets the same answer.
 */
export function lineOfSight(
  grid: TheaterGrid | null,
  clutterHeightM: Record<TerrainKey, number>,
  from: GeoPoint,
  fromHeightM: number,
  to: GeoPoint,
  toHeightM: number,
): boolean {
  if (!grid) return true;
  const a = cellIndexAt(grid, from);
  const b = cellIndexAt(grid, to);
  if (a < 0 || b < 0 || a === b) return true;

  const { bbox, cols, rows, cellSizeM, elevation, terrain } = grid;
  const toX = (p: GeoPoint) => ((p.lon - bbox.west) / (bbox.east - bbox.west)) * cols;
  const toY = (p: GeoPoint) => ((bbox.north - p.lat) / (bbox.north - bbox.south)) * rows;
  const ground = (i: number) => (terrain[i] === TerrainClass.Water ? Math.max(0, elevation[i]!) : elevation[i]!);
  const cover = (i: number) => {
    const key = terrainKeyOf(terrain[i]!);
    return key ? clutterHeightM[key] : 0;
  };

  const ax = toX(from);
  const ay = toY(from);
  const dx = toX(to) - ax;
  const dy = toY(to) - ay;
  const distM = Math.sqrt(dx * dx + dy * dy) * cellSizeM;
  const za = ground(a) + fromHeightM;
  const zb = ground(b) + toHeightM;
  const steps = Math.max(1, Math.ceil(distM / (cellSizeM / 2)));

  for (let k = 1; k < steps; k++) {
    const f = k / steps;
    const col = Math.min(cols - 1, Math.max(0, Math.floor(ax + dx * f)));
    const row = Math.min(rows - 1, Math.max(0, Math.floor(ay + dy * f)));
    const i = row * cols + col;
    if (i === a || i === b) continue;
    const s = f * distM;
    const bulge = (s * (distM - s)) / (2 * EFFECTIVE_EARTH_RADIUS_M);
    if (ground(i) + cover(i) + bulge > za + (zb - za) * f) return false;
  }
  return true;
}

/**
 * The factor `table` gives for the ground at `p` (concealment for detection,
 * cover for fire); 1 without a grid, outside it, or on water.
 */
export function terrainFactorAt(grid: TheaterGrid | null, table: Record<TerrainKey, number>, p: GeoPoint): number {
  if (!grid) return 1;
  const i = cellIndexAt(grid, p);
  if (i < 0) return 1;
  const key = terrainKeyOf(grid.terrain[i]!);
  return key ? table[key] : 1;
}

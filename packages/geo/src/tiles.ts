import type { BBox } from "./bbox";

/** Web-mercator tile address. */
export interface TileXYZ {
  x: number;
  y: number;
  z: number;
}

const MAX_MERCATOR_LAT = 85.0511287798066;

/** Tile containing a lon/lat at zoom `z`. */
export function lonLatToTile(lon: number, lat: number, z: number): TileXYZ {
  const n = 2 ** z;
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  const x = Math.floor(((lon + 180) / 360) * n);
  const y = Math.floor(((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n);
  return { x: clamp(x, 0, n - 1), y: clamp(y, 0, n - 1), z };
}

/** Geographic bounds of a tile. */
export function tileBBox({ x, y, z }: TileXYZ): BBox {
  const n = 2 ** z;
  const lonAt = (tx: number) => (tx / n) * 360 - 180;
  const latAt = (ty: number) => (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / n))) * 180) / Math.PI;
  return { west: lonAt(x), east: lonAt(x + 1), north: latAt(y), south: latAt(y + 1) };
}

/** Every tile at zoom `z` that touches the box. */
export function tilesForBBox(b: BBox, z: number): TileXYZ[] {
  const nw = lonLatToTile(b.west, b.north, z);
  const se = lonLatToTile(b.east, b.south, z);
  const tiles: TileXYZ[] = [];
  for (let y = nw.y; y <= se.y; y++) {
    for (let x = nw.x; x <= se.x; x++) tiles.push({ x, y, z });
  }
  return tiles;
}

/** Fill a `{z}/{x}/{y}` URL template. */
export function tileUrl(template: string, t: TileXYZ): string {
  return template.replace("{z}", String(t.z)).replace("{x}", String(t.x)).replace("{y}", String(t.y));
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

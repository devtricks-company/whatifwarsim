import type { BBox } from "./bbox";

/** Web-mercator tile address. */
export interface TileXYZ {
  x: number;
  y: number;
  z: number;
}

export const MAX_MERCATOR_LAT = 85.0511287798066;

/** Fractional web-mercator tile x of a longitude at zoom `z`. */
export function lonToTileX(lon: number, z: number): number {
  return ((lon + 180) / 360) * 2 ** z;
}

/** Fractional web-mercator tile y of a latitude at zoom `z` (latitude clamped to the mercator limit). */
export function latToTileY(lat: number, z: number): number {
  const clampedLat = Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
  const latRad = (clampedLat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * 2 ** z;
}

/** Longitude of a fractional tile x at zoom `z`. */
export function tileXToLon(tx: number, z: number): number {
  return (tx / 2 ** z) * 360 - 180;
}

/** Latitude of a fractional tile y at zoom `z`. */
export function tileYToLat(ty: number, z: number): number {
  return (Math.atan(Math.sinh(Math.PI * (1 - (2 * ty) / 2 ** z))) * 180) / Math.PI;
}

/** Tile containing a lon/lat at zoom `z`. */
export function lonLatToTile(lon: number, lat: number, z: number): TileXYZ {
  const n = 2 ** z;
  const x = Math.floor(lonToTileX(lon, z));
  const y = Math.floor(latToTileY(lat, z));
  return { x: clamp(x, 0, n - 1), y: clamp(y, 0, n - 1), z };
}

/** Geographic bounds of a tile. */
export function tileBBox({ x, y, z }: TileXYZ): BBox {
  return { west: tileXToLon(x, z), east: tileXToLon(x + 1, z), north: tileYToLat(y, z), south: tileYToLat(y + 1, z) };
}

/** Number of tiles at zoom `z` that touch the box (without listing them). */
export function countTilesForBBox(b: BBox, z: number): number {
  const nw = lonLatToTile(b.west, b.north, z);
  const se = lonLatToTile(b.east, b.south, z);
  return (se.x - nw.x + 1) * (se.y - nw.y + 1);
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

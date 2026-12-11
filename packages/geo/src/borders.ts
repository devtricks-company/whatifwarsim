import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

/** A country border from one vector tile, in tile units: 0–1 across the tile, y down (it may run a little past the edges). */
export interface BorderLine {
  /** Disputed or de facto border (OpenMapTiles `disputed`). */
  disputed: boolean;
  /** Flat x, y pairs. */
  points: number[];
}

/** MVT line geometry. */
const LINE = 2;

/**
 * Land borders between countries in an OpenMapTiles vector tile: `boundary` lines at admin level 2 that are not maritime
 * (sea borders and the limits of territorial waters are left out).
 */
export function decodeCountryBorders(bytes: Uint8Array): BorderLine[] {
  const layer = new VectorTile(new PbfReader(bytes)).layers["boundary"];
  if (!layer) return [];
  const out: BorderLine[] = [];
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.type !== LINE || Number(f.properties["admin_level"]) !== 2 || Number(f.properties["maritime"] ?? 0) === 1) continue;
    const disputed = Number(f.properties["disputed"] ?? 0) === 1;
    for (const line of f.loadGeometry()) {
      if (line.length < 2) continue;
      const points: number[] = [];
      for (const p of line) points.push(p.x / f.extent, p.y / f.extent);
      out.push({ disputed, points });
    }
  }
  return out;
}

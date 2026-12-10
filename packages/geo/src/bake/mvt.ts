import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import type { LonLat } from "../bbox";
import { tileXToLon, tileYToLat, type TileXYZ } from "../tiles";
import { classifyFeature, type VectorFeature } from "./rasterize";

/** OpenMapTiles layers the bake reads. */
export const BAKE_VECTOR_LAYERS = ["water", "landcover", "landuse", "transportation"] as const;

/** MVT geometry types. */
const LINE = 2;
const POLYGON = 3;

/**
 * Decode a Mapbox Vector Tile into lon/lat features, keeping only those that
 * affect the grid (see `classifyFeature`).
 */
export function decodeVectorTile(bytes: Uint8Array, tile: TileXYZ): VectorFeature[] {
  const vt = new VectorTile(new PbfReader(bytes));
  const out: VectorFeature[] = [];
  for (const layerName of BAKE_VECTOR_LAYERS) {
    const layer = vt.layers[layerName];
    if (!layer) continue;
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i);
      const kind = f.type === POLYGON ? "polygon" : f.type === LINE ? "line" : null;
      if (!kind) continue;
      const cls = String(f.properties["class"] ?? "");
      if (!classifyFeature(layerName, cls, kind)) continue;
      const extent = f.extent;
      const parts: LonLat[][] = f
        .loadGeometry()
        .map((ring) => ring.map((p) => ({ lon: tileXToLon(tile.x + p.x / extent, tile.z), lat: tileYToLat(tile.y + p.y / extent, tile.z) })));
      out.push(kind === "polygon" ? { kind, layer: layerName, cls, rings: parts } : { kind, layer: layerName, cls, lines: parts });
    }
  }
  return out;
}

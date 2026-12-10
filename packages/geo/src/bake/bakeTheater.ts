import type { BBox } from "../bbox";
import { cellCenter, type GridPlan, type TheaterGrid } from "../grid";
import {
  OPENFREEMAP_ATTRIBUTION,
  OPENFREEMAP_TILEJSON_URL,
  TERRARIUM_ATTRIBUTION,
  TERRARIUM_TILE_URL,
  type TerrainSource,
} from "../sources";
import { decodeTerrariumPixels } from "../terrarium";
import { tilesForBBox, tileUrl, type TileXYZ } from "../tiles";
import { raiseCoastalLand } from "./coast";
import { ElevationMosaic } from "./elevation";
import { decodeVectorTile } from "./mvt";
import { GridRasterizer } from "./rasterize";
import { chooseElevationZoom, chooseVectorZoom } from "./zoom";

/** RGBA pixels of a decoded image. */
export interface DecodedImage {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** Anything with an `aborted` flag, e.g. an AbortSignal. */
export interface CancelSignal {
  readonly aborted: boolean;
}

/** Network and image decoding, supplied by the caller (browser worker, Node, tests). */
export interface BakeIO {
  /** Fetch a URL's body as bytes (decompressed). Throw on failure. */
  fetchBytes(url: string, signal?: CancelSignal): Promise<Uint8Array>;
  fetchJson(url: string, signal?: CancelSignal): Promise<unknown>;
  /** Decode PNG bytes to RGBA without colour-space conversion. */
  decodePng(bytes: Uint8Array): Promise<DecodedImage>;
}

export interface BakeProgress {
  phase: "elevation" | "map data";
  /** Tiles loaded so far, across both phases. */
  done: number;
  total: number;
}

export interface BakeOptions {
  onProgress?: (progress: BakeProgress) => void;
  signal?: CancelSignal;
  /** Most tiles per layer. Default 64. */
  maxTiles?: number;
  /** Parallel tile requests. Default 6. */
  concurrency?: number;
  /** `{z}/{x}/{y}` template for Terrarium PNG tiles. */
  elevationTileUrl?: string;
  /** TileJSON describing OpenMapTiles-schema vector tiles. */
  vectorTileJsonUrl?: string;
}

export class BakeCancelledError extends Error {
  constructor() {
    super("Theater baking was cancelled.");
    this.name = "BakeCancelledError";
  }
}

const ELEVATION_MAX_ZOOM = 15;
const VECTOR_MAX_ZOOM = 14;

/**
 * Bake a theater: fetch elevation and vector tiles covering `bbox` and turn
 * them into a `TheaterGrid` of `plan.cols × plan.rows` cells.
 * The result does not depend on the order tiles arrive in.
 */
export async function bakeTheater(bbox: BBox, plan: GridPlan, io: BakeIO, options: BakeOptions = {}): Promise<TheaterGrid> {
  const {
    onProgress,
    signal,
    maxTiles = 64,
    concurrency = 6,
    elevationTileUrl = TERRARIUM_TILE_URL,
    vectorTileJsonUrl = OPENFREEMAP_TILEJSON_URL,
  } = options;
  if (!(bbox.east > bbox.west) || !(bbox.north > bbox.south)) throw new Error("Theater box is empty or crosses the 180° meridian.");

  checkCancelled(signal);
  const tileJson = (await io.fetchJson(vectorTileJsonUrl, signal)) as { tiles?: unknown; maxzoom?: unknown };
  const vectorTemplate = Array.isArray(tileJson.tiles) && typeof tileJson.tiles[0] === "string" ? tileJson.tiles[0] : null;
  if (!vectorTemplate) throw new Error(`Map data source ${vectorTileJsonUrl} lists no tile URL.`);
  const vectorMaxZoom = typeof tileJson.maxzoom === "number" ? Math.min(VECTOR_MAX_ZOOM, tileJson.maxzoom) : VECTOR_MAX_ZOOM;

  const elevationZoom = chooseElevationZoom(bbox, plan.cellSizeM, { maxZoom: ELEVATION_MAX_ZOOM, maxTiles });
  const vectorZoom = chooseVectorZoom(bbox, elevationZoom, { maxZoom: vectorMaxZoom, maxTiles });
  const elevationTiles = tilesForBBox(bbox, elevationZoom);
  const vectorTiles = tilesForBBox(bbox, vectorZoom);

  const progress: BakeProgress = { phase: "elevation", done: 0, total: elevationTiles.length + vectorTiles.length };
  const tick = () => {
    progress.done++;
    onProgress?.({ ...progress });
  };
  onProgress?.({ ...progress });

  const mosaic = new ElevationMosaic(bbox, elevationZoom);
  await forEachLimited(elevationTiles, concurrency, signal, async (t) => {
    const bytes = await withContext(`elevation tile ${tileName(t)}`, () => io.fetchBytes(tileUrl(elevationTileUrl, t), signal));
    const img = await withContext(`elevation tile ${tileName(t)}`, () => io.decodePng(bytes));
    if (img.width !== img.height) throw new Error(`Elevation tile ${tileName(t)} is not square.`);
    mosaic.setTile(t, decodeTerrariumPixels(img.data, img.width, img.height), img.width);
    tick();
  });

  progress.phase = "map data";
  const raster = new GridRasterizer(bbox, plan.cols, plan.rows);
  await forEachLimited(vectorTiles, concurrency, signal, async (t) => {
    const bytes = await withContext(`map data tile ${tileName(t)}`, () => io.fetchBytes(tileUrl(vectorTemplate, t), signal));
    for (const feature of decodeVectorTile(bytes, t)) raster.addFeature(feature);
    tick();
  });

  const elevation = new Array<number>(plan.cols * plan.rows);
  const grid = { bbox, cols: plan.cols, rows: plan.rows };
  for (let row = 0; row < plan.rows; row++) {
    for (let col = 0; col < plan.cols; col++) {
      const c = cellCenter(grid, col, row);
      elevation[row * plan.cols + col] = Math.round(mosaic.sample(c.lon, c.lat));
    }
  }
  raiseCoastalLand(elevation, raster.terrain, plan.cols, plan.rows);

  return {
    bbox: { ...bbox },
    cols: plan.cols,
    rows: plan.rows,
    cellSizeM: plan.cellSizeM,
    elevation,
    terrain: raster.terrain,
    road: raster.road,
    attribution: [TERRARIUM_ATTRIBUTION, OPENFREEMAP_ATTRIBUTION],
  };
}

/**
 * Default terrain source: Terrarium elevation tiles + OpenFreeMap vector tiles,
 * fetched and decoded through `io` (in the browser: fetch + OffscreenCanvas).
 */
export function createWebTerrainSource(io: BakeIO, defaults: Omit<BakeOptions, "onProgress" | "signal"> = {}): TerrainSource {
  return {
    attribution: [TERRARIUM_ATTRIBUTION, OPENFREEMAP_ATTRIBUTION],
    bake: (bbox, plan, options = {}) => bakeTheater(bbox, plan, io, { ...defaults, ...options }),
  };
}

function checkCancelled(signal?: CancelSignal): void {
  if (signal?.aborted) throw new BakeCancelledError();
}

function tileName(t: TileXYZ): string {
  return `${t.z}/${t.x}/${t.y}`;
}

async function withContext<T>(what: string, fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof BakeCancelledError) throw err;
    throw new Error(`Could not load ${what}: ${err instanceof Error ? err.message : String(err)}`, { cause: err });
  }
}

/** Run `fn` over `items` with at most `limit` in flight; stop at the first error or cancellation. */
async function forEachLimited<T>(items: readonly T[], limit: number, signal: CancelSignal | undefined, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  let failed = false;
  const worker = async () => {
    while (!failed && next < items.length) {
      checkCancelled(signal);
      const item = items[next++]!;
      try {
        await fn(item);
      } catch (err) {
        failed = true;
        throw err;
      }
    }
    checkCancelled(signal);
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
}

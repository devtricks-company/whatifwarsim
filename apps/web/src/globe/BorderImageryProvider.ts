import { decodeCountryBorders, OPENFREEMAP_TILEJSON_URL, type BorderLine } from "@whatifsim/geo";
import {
  Credit,
  Event,
  RequestState,
  Resource,
  WebMercatorTilingScheme,
  type ImageryProvider,
  type ImageryTypes,
  type Proxy as CesiumProxy,
  type Request,
  type TileDiscardPolicy,
} from "cesium";
import { BORDER_TILE_SIZE, borderSource, borderTileLines, borderWidthScale, drawBorderLines, type BorderSource } from "./borderTiles";

/** OpenFreeMap serves vector tiles down to zoom 14; deeper border tiles are drawn from their zoom-14 ancestor. */
const MAX_VECTOR_ZOOM = 14;
/** Decoded vector tiles kept in memory. */
const CACHE_SIZE = 64;
/** Wait before asking for the tile list again after it failed to load (offline, blocked). */
const RETRY_MS = 30_000;

interface TileSet {
  /** `{z}/{x}/{y}` URL template of the current planet build. */
  url: string;
  maxZoom: number;
}

/**
 * Country borders drawn as imagery: OpenStreetMap land borders between countries, from the same OpenFreeMap vector tiles
 * the theater bake reads, as a bright line with a dark casing. Being imagery, the lines drape on 3D terrain and keep their
 * width on screen at every zoom.
 */
export class BorderImageryProvider implements ImageryProvider {
  readonly tilingScheme = new WebMercatorTilingScheme();
  readonly rectangle = this.tilingScheme.rectangle;
  readonly tileWidth = BORDER_TILE_SIZE;
  readonly tileHeight = BORDER_TILE_SIZE;
  readonly minimumLevel = 0;
  readonly maximumLevel = 20;
  readonly tileDiscardPolicy = undefined as unknown as TileDiscardPolicy;
  readonly proxy = undefined as unknown as CesiumProxy;
  readonly errorEvent = new Event();
  readonly credit = new Credit("Country borders: OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors");
  readonly hasAlphaChannel = true;

  private tileSet: TileSet | null | undefined; // undefined: not loaded yet; null: failed
  private tileSetLoading = false;
  private tileSetFailedAt = 0;
  private readonly cache = new Map<string, BorderLine[]>();
  /** Vector tiles that several border tiles are drawn from, while they load. */
  private readonly shared = new Map<string, Promise<BorderLine[]>>();

  getTileCredits(): Credit[] {
    return [];
  }

  pickFeatures(): undefined {
    return undefined;
  }

  /** Undefined asks Cesium to try again on a later frame (the tile list is still loading, or too many requests are out). */
  requestImage(x: number, y: number, level: number, request?: Request): Promise<ImageryTypes> | undefined {
    const tileSet = this.currentTileSet();
    if (tileSet === undefined) return undefined;
    if (tileSet === null) return Promise.resolve(emptyTile());
    const src = borderSource(x, y, level, tileSet.maxZoom);
    const key = `${src.z}/${src.x}/${src.y}`;
    const cached = this.cache.get(key);
    if (cached) return Promise.resolve(drawTile(cached, src, level));
    const url = tileSet.url.replace("{z}", String(src.z)).replace("{x}", String(src.x)).replace("{y}", String(src.y));
    if (src.scale > 1) {
      // Several border tiles share this vector tile: load it once, outside Cesium's request queue, so cancelling one
      // border tile cannot fail the others.
      let loading = this.shared.get(key);
      if (!loading) {
        loading = this.load(key, url).finally(() => this.shared.delete(key));
        this.shared.set(key, loading);
      }
      return loading.then((lines) => drawTile(lines, src, level));
    }
    return this.load(key, url, request)?.then((lines) => drawTile(lines, src, level));
  }

  /** Fetch and decode a vector tile. Undefined when Cesium's request queue is full. */
  private load(key: string, url: string): Promise<BorderLine[]>;
  private load(key: string, url: string, request: Request | undefined): Promise<BorderLine[]> | undefined;
  private load(key: string, url: string, request?: Request): Promise<BorderLine[]> | undefined {
    const fetching = new Resource({ url, ...(request ? { request } : {}) }).fetchArrayBuffer();
    if (!fetching) return undefined;
    return fetching.then(
      (buffer) => {
        const lines = buffer ? decodeCountryBorders(new Uint8Array(buffer)) : [];
        this.remember(key, lines);
        return lines;
      },
      (error: unknown) => {
        // A cancelled request goes back to Cesium, which asks again when the tile is needed. Any other failure (a missing
        // tile, the network) leaves the tile without borders rather than failing it.
        if (request?.state === RequestState.CANCELLED) throw error;
        return [];
      },
    );
  }

  private remember(key: string, lines: BorderLine[]): void {
    this.cache.delete(key);
    this.cache.set(key, lines);
    if (this.cache.size > CACHE_SIZE) this.cache.delete(this.cache.keys().next().value!);
  }

  /** The tile list (TileJSON), loaded on first use; null while it cannot be loaded. */
  private currentTileSet(): TileSet | null | undefined {
    if (this.tileSet) return this.tileSet;
    if (this.tileSet === null && Date.now() - this.tileSetFailedAt < RETRY_MS) return null;
    if (!this.tileSetLoading) {
      this.tileSetLoading = true;
      void fetch(OPENFREEMAP_TILEJSON_URL)
        .then((response) => (response.ok ? (response.json() as Promise<{ tiles?: unknown; maxzoom?: unknown } | null>) : null))
        .then((json) => {
          const tiles = json?.tiles;
          const url = Array.isArray(tiles) && typeof tiles[0] === "string" ? tiles[0] : null;
          if (!url) throw new Error("No tile URL in the OpenFreeMap tile list");
          const maxZoom = typeof json?.maxzoom === "number" ? Math.min(MAX_VECTOR_ZOOM, json.maxzoom) : MAX_VECTOR_ZOOM;
          this.tileSet = { url, maxZoom };
        })
        .catch(() => {
          this.tileSet = null;
          this.tileSetFailedAt = Date.now();
        })
        .finally(() => {
          this.tileSetLoading = false;
        });
    }
    return this.tileSet === null ? null : undefined;
  }
}

function drawTile(lines: readonly BorderLine[], src: BorderSource, level: number): HTMLCanvasElement {
  const inTile = borderTileLines(lines, src);
  if (inTile.length === 0) return emptyTile();
  const canvas = document.createElement("canvas");
  canvas.width = BORDER_TILE_SIZE;
  canvas.height = BORDER_TILE_SIZE;
  drawBorderLines(canvas.getContext("2d")!, inTile, borderWidthScale(level));
  return canvas;
}

/** A tile with no border in it: one transparent pixel. */
function emptyTile(): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  return canvas;
}

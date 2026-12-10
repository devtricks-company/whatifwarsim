import type { BBox, LonLat } from "../bbox";
import { TerrainClass } from "../grid";

/** A map feature in lon/lat, decoded from a vector tile. */
export type VectorFeature =
  | { kind: "polygon"; layer: string; cls: string; /** Outer rings and holes together (filled even-odd). */ rings: LonLat[][] }
  | { kind: "line"; layer: string; cls: string; lines: LonLat[][] };

export type FeatureEffect = { terrain: TerrainClass } | { road: true } | null;

/** When features overlap, the higher priority wins. */
const TERRAIN_PRIORITY: Record<TerrainClass, number> = {
  [TerrainClass.Open]: 0,
  [TerrainClass.Rough]: 1,
  [TerrainClass.Forest]: 2,
  [TerrainClass.Wetland]: 3,
  [TerrainClass.Urban]: 4,
  [TerrainClass.Water]: 5,
};

/** OpenMapTiles schema → terrain class (https://openmaptiles.org/schema/). */
const LANDCOVER: Record<string, TerrainClass> = {
  wood: TerrainClass.Forest,
  wetland: TerrainClass.Wetland,
  rock: TerrainClass.Rough,
  sand: TerrainClass.Rough,
  ice: TerrainClass.Rough,
};
const URBAN_LANDUSE = new Set(["residential", "commercial", "industrial", "retail"]);
/** Roads a military column can use; minor roads and tracks are left out. */
const ROAD_CLASSES = new Set(["motorway", "trunk", "primary", "secondary", "tertiary"]);

/** What a feature contributes to the grid, or null to ignore it. */
export function classifyFeature(layer: string, cls: string, kind: VectorFeature["kind"]): FeatureEffect {
  if (kind === "polygon") {
    if (layer === "water") return cls === "swimming_pool" ? null : { terrain: TerrainClass.Water };
    if (layer === "landcover") {
      const terrain = LANDCOVER[cls];
      return terrain === undefined ? null : { terrain };
    }
    if (layer === "landuse") return URBAN_LANDUSE.has(cls) ? { terrain: TerrainClass.Urban } : null;
    return null;
  }
  if (layer === "transportation" && ROAD_CLASSES.has(cls)) return { road: true };
  return null;
}

/** Paints map features into terrain and road arrays for a theater grid. */
export class GridRasterizer {
  readonly terrain: TerrainClass[];
  readonly road: number[];
  private readonly priority: Int8Array;

  constructor(
    readonly bbox: BBox,
    readonly cols: number,
    readonly rows: number,
  ) {
    this.terrain = new Array<TerrainClass>(cols * rows).fill(TerrainClass.Open);
    this.road = new Array<number>(cols * rows).fill(0);
    this.priority = new Int8Array(cols * rows);
  }

  addFeature(f: VectorFeature): void {
    const effect = classifyFeature(f.layer, f.cls, f.kind);
    if (!effect) return;
    if (f.kind === "polygon" && "terrain" in effect) this.fillPolygon(f.rings, effect.terrain);
    else if (f.kind === "line" && "road" in effect) for (const line of f.lines) this.drawRoad(line);
  }

  /** Fill every cell whose centre is inside the polygon (even-odd rule). */
  fillPolygon(rings: readonly LonLat[][], terrain: TerrainClass): void {
    const pts = rings.map((ring) => ring.map((p) => this.toGrid(p)));
    let ymin = Infinity;
    let ymax = -Infinity;
    for (const ring of pts) {
      for (const p of ring) {
        ymin = Math.min(ymin, p.y);
        ymax = Math.max(ymax, p.y);
      }
    }
    const r0 = Math.max(0, Math.ceil(ymin - 0.5));
    const r1 = Math.min(this.rows - 1, Math.floor(ymax - 0.5));
    const xs: number[] = [];
    for (let r = r0; r <= r1; r++) {
      const yc = r + 0.5;
      xs.length = 0;
      for (const ring of pts) {
        const n = ring.length;
        for (let i = 0; i < n; i++) {
          const p = ring[i]!;
          const q = ring[(i + 1) % n]!;
          if ((p.y <= yc && q.y > yc) || (q.y <= yc && p.y > yc)) xs.push(p.x + ((yc - p.y) * (q.x - p.x)) / (q.y - p.y));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        // Cell c is inside when xs[k] <= c + 0.5 < xs[k + 1].
        const c0 = Math.max(0, Math.ceil(xs[k]! - 0.5));
        const c1 = Math.min(this.cols - 1, Math.ceil(xs[k + 1]! - 0.5) - 1);
        for (let c = c0; c <= c1; c++) this.paint(r * this.cols + c, terrain);
      }
    }
  }

  /** Mark every cell a polyline passes through (exact grid traversal). */
  drawRoad(line: readonly LonLat[]): void {
    for (let i = 0; i + 1 < line.length; i++) this.traverse(this.toGrid(line[i]!), this.toGrid(line[i + 1]!));
  }

  private traverse(a: { x: number; y: number }, b: { x: number; y: number }): void {
    let cx = Math.floor(a.x);
    let cy = Math.floor(a.y);
    const ex = Math.floor(b.x);
    const ey = Math.floor(b.y);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const stepX = Math.sign(dx);
    const stepY = Math.sign(dy);
    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : Infinity;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : Infinity;
    let tMaxX = dx !== 0 ? ((stepX > 0 ? cx + 1 : cx) - a.x) / dx : Infinity;
    let tMaxY = dy !== 0 ? ((stepY > 0 ? cy + 1 : cy) - a.y) / dy : Infinity;
    this.markRoad(cx, cy);
    const steps = Math.abs(ex - cx) + Math.abs(ey - cy);
    for (let i = 0; i < steps; i++) {
      if (tMaxX < tMaxY) {
        cx += stepX;
        tMaxX += tDeltaX;
      } else {
        cy += stepY;
        tMaxY += tDeltaY;
      }
      this.markRoad(cx, cy);
    }
  }

  private markRoad(col: number, row: number): void {
    if (col >= 0 && row >= 0 && col < this.cols && row < this.rows) this.road[row * this.cols + col] = 1;
  }

  private paint(index: number, terrain: TerrainClass): void {
    const p = TERRAIN_PRIORITY[terrain];
    if (p > this.priority[index]!) {
      this.priority[index] = p;
      this.terrain[index] = terrain;
    }
  }

  /** Lon/lat → fractional grid coordinates (x = column, y = row from the north edge). */
  private toGrid(p: LonLat): { x: number; y: number } {
    const { west, east, south, north } = this.bbox;
    return { x: ((p.lon - west) / (east - west)) * this.cols, y: ((north - p.lat) / (north - south)) * this.rows };
  }
}

import type { BBox } from "../bbox";
import { latToTileY, lonLatToTile, lonToTileX, type TileXYZ } from "../tiles";

/**
 * Elevation tiles stitched into one height field (row-major, metres), covering
 * every tile at zoom `z` that touches the theater.
 */
export class ElevationMosaic {
  readonly z: number;
  readonly tileSize: number;
  /** Tile address of the north-west tile. */
  readonly x0: number;
  readonly y0: number;
  readonly tilesX: number;
  readonly tilesY: number;
  readonly width: number;
  readonly height: number;
  readonly heights: Float32Array;

  constructor(bbox: BBox, z: number, tileSize = 256) {
    const nw = lonLatToTile(bbox.west, bbox.north, z);
    const se = lonLatToTile(bbox.east, bbox.south, z);
    this.z = z;
    this.tileSize = tileSize;
    this.x0 = nw.x;
    this.y0 = nw.y;
    this.tilesX = se.x - nw.x + 1;
    this.tilesY = se.y - nw.y + 1;
    this.width = this.tilesX * tileSize;
    this.height = this.tilesY * tileSize;
    this.heights = new Float32Array(this.width * this.height);
  }

  /** Copy one decoded tile (tileSize × tileSize heights) into place. */
  setTile(tile: TileXYZ, tileHeights: ArrayLike<number>, size: number): void {
    if (tile.z !== this.z) throw new Error(`tile zoom ${tile.z} does not match mosaic zoom ${this.z}`);
    if (size !== this.tileSize) throw new Error(`elevation tile is ${size} px, expected ${this.tileSize} px`);
    const tx = tile.x - this.x0;
    const ty = tile.y - this.y0;
    if (tx < 0 || ty < 0 || tx >= this.tilesX || ty >= this.tilesY) throw new Error(`tile ${tile.z}/${tile.x}/${tile.y} is outside the mosaic`);
    for (let row = 0; row < size; row++) {
      const dst = (ty * size + row) * this.width + tx * size;
      for (let col = 0; col < size; col++) this.heights[dst + col] = tileHeights[row * size + col] ?? 0;
    }
  }

  /** Bilinear height at a lon/lat, metres (clamped to the mosaic's edge). */
  sample(lon: number, lat: number): number {
    const px = clamp((lonToTileX(lon, this.z) - this.x0) * this.tileSize - 0.5, 0, this.width - 1);
    const py = clamp((latToTileY(lat, this.z) - this.y0) * this.tileSize - 0.5, 0, this.height - 1);
    const x0 = Math.floor(px);
    const y0 = Math.floor(py);
    const x1 = Math.min(x0 + 1, this.width - 1);
    const y1 = Math.min(y0 + 1, this.height - 1);
    const fx = px - x0;
    const fy = py - y0;
    const h = this.heights;
    const top = h[y0 * this.width + x0]! * (1 - fx) + h[y0 * this.width + x1]! * fx;
    const bottom = h[y1 * this.width + x0]! * (1 - fx) + h[y1 * this.width + x1]! * fx;
    return top * (1 - fy) + bottom * fy;
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

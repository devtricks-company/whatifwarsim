import type { BorderLine } from "@whatifsim/geo";

/** Border tiles are drawn at 512 px, the size OpenMapTiles vector tiles are made for. */
export const BORDER_TILE_SIZE = 512;

/**
 * Below this level the whole world spans a few tiles. They are drawn from the single world vector tile (about 50 kB),
 * because the continental tiles in between carry every other map layer too and weigh up to about 1 MB each.
 */
export const WORLD_TILE_LEVELS = 3;

/** The vector tile a border tile is drawn from, and where the border tile sits inside it. */
export interface BorderSource {
  z: number;
  x: number;
  y: number;
  /** Border tiles across one side of the source tile (1 when they are the same tile). */
  scale: number;
  /** The border tile's column and row inside the source tile (0 … scale − 1). */
  col: number;
  row: number;
}

/**
 * The vector tile that a border tile (web-mercator x, y at `level`) is drawn from: the same tile when the vector tiles go
 * that deep, else its ancestor at `maxZoom`; the world tile for the first few levels.
 */
export function borderSource(x: number, y: number, level: number, maxZoom: number): BorderSource {
  const z = level < WORLD_TILE_LEVELS ? 0 : Math.min(level, maxZoom);
  const scale = 2 ** (level - z);
  const sx = Math.floor(x / scale);
  const sy = Math.floor(y / scale);
  return { z, x: sx, y: sy, scale, col: x - sx * scale, row: y - sy * scale };
}

/** Line widths and colours in border-tile pixels: a bright line with a dark casing reads on desert, forest and sea alike. */
export const BORDER_STYLE = {
  casing: { color: "rgba(0, 0, 0, 0.6)", width: 6.5 },
  line: { color: "rgba(255, 255, 255, 0.95)", width: 3 },
  /** Disputed and de facto borders are dashed. */
  disputedDash: [14, 10],
} as const;

/**
 * How much wider than BORDER_STYLE to draw a tile at `level`. Cesium shows the world tiles enlarged (a tile pixel spans
 * about two screen pixels) and deeper tiles shrunk (down to half a screen pixel), so the same width would look heavy on
 * the whole globe and thin over a theater.
 */
export function borderWidthScale(level: number): number {
  return level < WORLD_TILE_LEVELS ? 0.8 : 1.5;
}

/** The lines in border-tile pixels (only those that cross the tile, with a margin for the line width). */
export function borderTileLines(lines: readonly BorderLine[], src: BorderSource, size = BORDER_TILE_SIZE): BorderLine[] {
  const margin = BORDER_STYLE.casing.width * 2;
  const out: BorderLine[] = [];
  for (const line of lines) {
    const points: number[] = new Array(line.points.length);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < line.points.length; i += 2) {
      const px = (line.points[i]! * src.scale - src.col) * size;
      const py = (line.points[i + 1]! * src.scale - src.row) * size;
      points[i] = px;
      points[i + 1] = py;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    if (maxX < -margin || maxY < -margin || minX > size + margin || minY > size + margin) continue;
    out.push({ disputed: line.disputed, points });
  }
  return out;
}

/** Draw border lines (already in tile pixels): every casing first, then every line, so crossings stay clean. */
export function drawBorderLines(ctx: CanvasRenderingContext2D, lines: readonly BorderLine[], widthScale = 1): void {
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const pass of [BORDER_STYLE.casing, BORDER_STYLE.line]) {
    ctx.strokeStyle = pass.color;
    ctx.lineWidth = pass.width * widthScale;
    for (const disputed of [false, true]) {
      ctx.setLineDash(disputed ? BORDER_STYLE.disputedDash.map((d) => d * widthScale) : []);
      ctx.beginPath();
      for (const line of lines) {
        if (line.disputed !== disputed) continue;
        ctx.moveTo(line.points[0]!, line.points[1]!);
        for (let i = 2; i < line.points.length; i += 2) ctx.lineTo(line.points[i]!, line.points[i + 1]!);
      }
      ctx.stroke();
    }
  }
}

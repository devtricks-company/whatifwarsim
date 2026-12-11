/** Finding places on the baked grid for units to stand: land, open water, coast, high ground. */
import { cellCenter, cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo";
import { distanceM, type GeoPoint } from "@whatifsim/sim";

/** Smallest sea `largestSea` counts, km²: anything smaller is a lake or a harbour, too small for ships to fight on. */
export const MIN_SEA_KM2 = 50;

/**
 * Centre of the highest land cell within `radiusM` of `p`, other than the
 * cell `p` is in; ties go to the one nearest `p`, then to the first from the
 * north-west. Null if there is none.
 */
export function highGround(grid: TheaterGrid, p: GeoPoint, radiusM: number): GeoPoint | null {
  const own = cellIndexAt(grid, p);
  let best: { i: number; elevation: number; d: number } | null = null;
  for (let i = 0; i < grid.terrain.length; i++) {
    if (i === own || grid.terrain[i] === TerrainClass.Water) continue;
    const col = i % grid.cols;
    const c = cellCenter(grid, col, (i - col) / grid.cols);
    const d = distanceM(p, c);
    if (d > radiusM) continue;
    const elevation = grid.elevation[i]!;
    if (!best || elevation > best.elevation || (elevation === best.elevation && d < best.d)) best = { i, elevation, d };
  }
  if (!best) return null;
  const col = best.i % grid.cols;
  const c = cellCenter(grid, col, (best.i - col) / grid.cols);
  return { lon: c.lon, lat: c.lat };
}

/**
 * The cells of the largest body of water in the grid, as a mask (1 = in it),
 * or null if it is smaller than `MIN_SEA_KM2`. Cells count as joined only
 * side by side, as ships cannot slip between two land cells that touch at a
 * corner. Ties go to the body found first, scanning from the north-west.
 */
export function largestSea(grid: TheaterGrid): Uint8Array | null {
  const { cols, rows, terrain } = grid;
  const label = new Int32Array(cols * rows).fill(-1);
  let best = -1;
  let bestSize = 0;
  const queue: number[] = [];
  for (let start = 0; start < cols * rows; start++) {
    if (terrain[start] !== TerrainClass.Water || label[start] !== -1) continue;
    label[start] = start;
    queue.length = 0;
    queue.push(start);
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k]!;
      const col = i % cols;
      const row = (i - col) / cols;
      for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const c = col + dc;
        const r = row + dr;
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const j = r * cols + c;
        if (terrain[j] !== TerrainClass.Water || label[j] !== -1) continue;
        label[j] = start;
        queue.push(j);
      }
    }
    if (queue.length > bestSize) {
      best = start;
      bestSize = queue.length;
    }
  }
  if (best < 0 || (bestSize * grid.cellSizeM * grid.cellSizeM) / 1e6 < MIN_SEA_KM2) return null;
  const mask = new Uint8Array(cols * rows);
  for (let i = 0; i < mask.length; i++) if (label[i] === best) mask[i] = 1;
  return mask;
}

/**
 * Centre of the cell of `sea` nearest to `p` that is open water (its eight
 * neighbours are in the sea too), or of the nearest cell of it if none is.
 */
export function nearestOpenWater(grid: TheaterGrid, sea: Uint8Array, p: GeoPoint): GeoPoint {
  const inSea = (c: number, r: number) => c >= 0 && r >= 0 && c < grid.cols && r < grid.rows && sea[r * grid.cols + c] === 1;
  const open = (col: number, row: number) => {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (!inSea(col + dc, row + dr)) return false;
    return true;
  };
  return (nearestCell(grid, p, open) ?? nearestCell(grid, p, inSea))!;
}

/** Centre of the land cell nearest to `p` with a side on `sea`, or null if the sea has no coast in the grid. */
export function nearestCoast(grid: TheaterGrid, sea: Uint8Array, p: GeoPoint): GeoPoint | null {
  const { cols, rows } = grid;
  const inSea = (c: number, r: number) => c >= 0 && r >= 0 && c < cols && r < rows && sea[r * cols + c] === 1;
  return nearestCell(grid, p, (col, row) => {
    if (grid.terrain[row * cols + col] === TerrainClass.Water) return false;
    return inSea(col, row - 1) || inSea(col + 1, row) || inSea(col, row + 1) || inSea(col - 1, row);
  });
}

/** Centre of the cell nearest to `p` (in cells) that passes `test`, or null if none does; ties go to the first from the north-west. */
function nearestCell(grid: TheaterGrid, p: GeoPoint, test: (col: number, row: number) => boolean): GeoPoint | null {
  const { cols, rows, bbox } = grid;
  const x = ((p.lon - bbox.west) / (bbox.east - bbox.west)) * cols;
  const y = ((bbox.north - p.lat) / (bbox.north - bbox.south)) * rows;
  let best: { col: number; row: number; d2: number } | null = null;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const d2 = (col + 0.5 - x) ** 2 + (row + 0.5 - y) ** 2;
      if (best && d2 >= best.d2) continue;
      if (test(col, row)) best = { col, row, d2 };
    }
  }
  if (!best) return null;
  const c = cellCenter(grid, best.col, best.row);
  return { lon: c.lon, lat: c.lat };
}

/**
 * The point itself if it is on land (or there is no grid, or it is outside it),
 * otherwise the centre of the nearest land cell.
 */
export function nearestLand(grid: TheaterGrid | null, p: GeoPoint): GeoPoint {
  if (!grid) return p;
  const index = cellIndexAt(grid, p);
  if (index < 0 || grid.terrain[index] !== TerrainClass.Water) return p;
  const col = index % grid.cols;
  const row = (index - col) / grid.cols;
  for (let r = 1; r < Math.max(grid.cols, grid.rows); r++) {
    let best: { col: number; row: number; d2: number } | null = null;
    for (let dr = -r; dr <= r; dr++) {
      for (let dc = -r; dc <= r; dc++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== r) continue;
        const c = col + dc;
        const rr = row + dr;
        if (c < 0 || rr < 0 || c >= grid.cols || rr >= grid.rows) continue;
        if (grid.terrain[rr * grid.cols + c] === TerrainClass.Water) continue;
        const d2 = dc * dc + dr * dr;
        if (!best || d2 < best.d2) best = { col: c, row: rr, d2 };
      }
    }
    if (best) {
      const center = cellCenter(grid, best.col, best.row);
      return { lon: center.lon, lat: center.lat };
    }
  }
  return p;
}

/**
 * The point itself if it is on water (or there is no grid, or it is outside
 * it), otherwise the centre of the nearest water cell; null if the grid has no
 * water at all.
 */
export function nearestWater(grid: TheaterGrid | null, p: GeoPoint): GeoPoint | null {
  if (!grid) return p;
  const index = cellIndexAt(grid, p);
  if (index < 0 || grid.terrain[index] === TerrainClass.Water) return p;
  return nearestCell(grid, p, (col, row) => grid.terrain[row * grid.cols + col] === TerrainClass.Water);
}

/** True for a land cell with water on one of its four sides: a quay, where a ship can lie alongside. */
export function isCoast(grid: TheaterGrid, index: number): boolean {
  if (grid.terrain[index] === TerrainClass.Water) return false;
  const col = index % grid.cols;
  const row = (index - col) / grid.cols;
  const water = (c: number, r: number) => c >= 0 && r >= 0 && c < grid.cols && r < grid.rows && grid.terrain[r * grid.cols + c] === TerrainClass.Water;
  return water(col, row - 1) || water(col + 1, row) || water(col, row + 1) || water(col - 1, row);
}

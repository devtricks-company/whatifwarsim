import { cellCenter, cellIndexAt, type TheaterGrid } from "@whatifsim/geo/grid";
import type { GeoPoint, SimContext, UnitState } from "../core/types";
import { topSpeedKph, unitSpeedField } from "./speed";

/** A circle a route keeps out of when it can (a minefield the unit's side knows of). */
export interface AvoidArea {
  position: GeoPoint;
  radiusM: number;
}

/**
 * Cells within an area to avoid take this many times longer to cross: routes
 * go round when a way round is less than this much longer, and a ship
 * already inside takes the shortest way out.
 */
export const AVOID_COST_FACTOR = 20;

export interface RoutePlan {
  /** From the start point to the destination, or to the closest reachable point when `blocked`. */
  path: GeoPoint[];
  /** True when the destination cannot be reached. */
  blocked: boolean;
}

const SQRT2 = Math.SQRT2;
/** Neighbour steps (column, row), in a fixed order so results never depend on iteration order. */
const STEPS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

/**
 * Fastest route for a unit from `from` to `to` over the baked grid (A*, 8 neighbours).
 * Land units keep to the land (and bridges), ships to the water.
 *
 * - The cost of a step is travel time: half the step at the speed of each cell
 *   (see `unitSpeedField`), with the unit's top speed as a cap.
 * - No diagonal step squeezes between two impassable cells.
 * - If the destination cannot be reached, the route ends at the reachable cell
 *   closest to it and `blocked` is set.
 * - A unit standing on a cell it cannot cross (a land unit dropped in the sea, a ship at a quay) may still step off it.
 * - Straight runs of cells are merged into one segment.
 * - Cells within `avoid` areas (widened by half a cell) cost `AVOID_COST_FACTOR`
 *   times their travel time: never closed, so a route into or out of one
 *   still exists.
 *
 * Without a grid, or when either point is outside it, the route is a straight line.
 * Only + − × ÷ and √ are used, with fixed tie-breaks, so every machine finds the same route.
 */
export function planRoute(
  ctx: SimContext,
  unit: Pick<UnitState, "mobility" | "maxSpeedKph">,
  from: GeoPoint,
  to: GeoPoint,
  avoid: readonly AvoidArea[] = [],
): RoutePlan {
  const straight: RoutePlan = { path: samePoint(from, to) ? [copy(from)] : [copy(from), copy(to)], blocked: false };
  const grid = ctx.grid;
  if (!grid) return straight;
  const start = cellIndexAt(grid, from);
  const goal = cellIndexAt(grid, to);
  if (start < 0 || goal < 0 || start === goal) return straight;

  const { cols, rows, cellSizeM } = grid;
  const n = cols * rows;
  const kph = unitSpeedField(ctx, grid, unit);
  const cap = unit.maxSpeedKph;
  /** Metres per second in each cell, capped by the unit's top speed. */
  const mps = new Float64Array(n);
  for (let i = 0; i < n; i++) mps[i] = Math.min(kph[i]!, cap) / 3.6;
  if (avoid.length > 0) for (const i of cellsWithin(grid, avoid)) mps[i] = mps[i]! / AVOID_COST_FACTOR;
  const vmax = topSpeedKph(ctx, unit) / 3.6;
  if (!(vmax > 0)) return { path: [copy(from)], blocked: true };

  const goalCol = goal % cols;
  const goalRow = (goal - goalCol) / cols;
  /** Grid distance to the goal in cells (diagonal steps count √2). */
  const cellsToGoal = (i: number): number => {
    const col = i % cols;
    const dx = Math.abs(col - goalCol);
    const dy = Math.abs((i - col) / cols - goalRow);
    return Math.max(dx, dy) + (SQRT2 - 1) * Math.min(dx, dy);
  };
  const heuristic = (i: number) => (cellsToGoal(i) * cellSizeM) / vmax;

  const g = new Float64Array(n).fill(Infinity);
  const parent = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const open = new MinHeap();
  g[start] = 0;
  open.push(start, heuristic(start));

  let found = false;
  let best = start;
  let bestDist = cellsToGoal(start);

  while (open.size > 0) {
    const i = open.pop();
    if (closed[i]) continue;
    closed[i] = 1;
    if (i === goal) {
      found = true;
      break;
    }
    const dist = cellsToGoal(i);
    if (dist < bestDist || (dist === bestDist && (g[i]! < g[best]! || (g[i] === g[best] && i < best)))) {
      best = i;
      bestDist = dist;
    }

    const col = i % cols;
    const row = (i - col) / cols;
    const si = mps[i]!;
    for (const [dc, dr] of STEPS) {
      const nc = col + dc;
      const nr = row + dr;
      if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
      const j = nr * cols + nc;
      if (closed[j]) continue;
      const sj = mps[j]!;
      if (!(sj > 0)) continue;
      const diagonal = dc !== 0 && dr !== 0;
      if (diagonal && (!(mps[row * cols + nc]! > 0) || !(mps[nr * cols + col]! > 0))) continue;
      const length = diagonal ? cellSizeM * SQRT2 : cellSizeM;
      const cost = si > 0 ? length / 2 / si + length / 2 / sj : length / sj;
      const ng = g[i]! + cost;
      if (ng < g[j]!) {
        g[j] = ng;
        parent[j] = i;
        open.push(j, ng + heuristic(j));
      }
    }
  }

  const end = found ? goal : best;
  if (end === start) return { path: [copy(from)], blocked: true };

  const cells: number[] = [];
  for (let i = end; i !== -1; i = parent[i]!) cells.push(i);
  cells.reverse();

  const path: GeoPoint[] = [copy(from)];
  for (let k = 1; k < cells.length - 1; k++) {
    if (!sameStep(cells[k - 1]!, cells[k]!, cells[k + 1]!, cols)) path.push(centerOf(cells[k]!));
  }
  path.push(found ? copy(to) : centerOf(end));
  return { path, blocked: !found };

  function centerOf(i: number): GeoPoint {
    const col = i % cols;
    const c = cellCenter(grid!, col, (i - col) / cols);
    return { lon: c.lon, lat: c.lat };
  }
}

/**
 * Indices of the cells whose centre lies within any of the areas widened by
 * half a cell, in increasing order. Cells count as squares of `cellSizeM`, as
 * everywhere in route planning, so this too needs no trigonometry.
 */
function cellsWithin(grid: TheaterGrid, areas: readonly AvoidArea[]): number[] {
  const { bbox, cols, rows, cellSizeM } = grid;
  const marked = new Uint8Array(cols * rows);
  for (const a of areas) {
    // The centre in cells (fractional), from the north-west corner.
    const fc = ((a.position.lon - bbox.west) / (bbox.east - bbox.west)) * cols;
    const fr = ((bbox.north - a.position.lat) / (bbox.north - bbox.south)) * rows;
    const reach = a.radiusM / cellSizeM + 0.5;
    const c0 = Math.max(0, Math.floor(fc - reach));
    const c1 = Math.min(cols - 1, Math.floor(fc + reach));
    const r0 = Math.max(0, Math.floor(fr - reach));
    const r1 = Math.min(rows - 1, Math.floor(fr + reach));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const dc = c + 0.5 - fc;
        const dr = r + 0.5 - fr;
        if (dc * dc + dr * dr <= reach * reach) marked[r * cols + c] = 1;
      }
    }
  }
  const cells: number[] = [];
  for (let i = 0; i < marked.length; i++) if (marked[i]) cells.push(i);
  return cells;
}

/** True when a → b and b → c are the same grid step (b is on a straight run). */
function sameStep(a: number, b: number, c: number, cols: number): boolean {
  const ac = a % cols;
  const bc = b % cols;
  const cc = c % cols;
  return bc - ac === cc - bc && (b - bc) / cols - (a - ac) / cols === (c - cc) / cols - (b - bc) / cols;
}

function samePoint(a: GeoPoint, b: GeoPoint): boolean {
  return a.lon === b.lon && a.lat === b.lat;
}

function copy(p: GeoPoint): GeoPoint {
  return { lon: p.lon, lat: p.lat };
}

/** Binary min-heap of cell indices keyed by cost; ties go to the lower index. */
class MinHeap {
  private readonly keys: number[] = [];
  private readonly items: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, key: number): void {
    const { keys, items } = this;
    let i = items.length;
    keys.push(key);
    items.push(item);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!this.less(i, p)) break;
      this.swap(i, p);
      i = p;
    }
  }

  pop(): number {
    const { keys, items } = this;
    const top = items[0]!;
    const lastKey = keys.pop()!;
    const lastItem = items.pop()!;
    if (items.length > 0) {
      keys[0] = lastKey;
      items[0] = lastItem;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let m = i;
        if (l < items.length && this.less(l, m)) m = l;
        if (r < items.length && this.less(r, m)) m = r;
        if (m === i) break;
        this.swap(i, m);
        i = m;
      }
    }
    return top;
  }

  private less(a: number, b: number): boolean {
    const ka = this.keys[a]!;
    const kb = this.keys[b]!;
    return ka < kb || (ka === kb && this.items[a]! < this.items[b]!);
  }

  private swap(a: number, b: number): void {
    const { keys, items } = this;
    [keys[a], keys[b]] = [keys[b]!, keys[a]!];
    [items[a], items[b]] = [items[b]!, items[a]!];
  }
}

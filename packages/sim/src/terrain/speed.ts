import { cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo/grid";
import type { GeoPoint, MobilityClass, MobilityProfile, SimContext, TerrainKey, UnitState } from "../core/types";

const TERRAIN_KEY: Record<Exclude<TerrainClass, typeof TerrainClass.Water>, TerrainKey> = {
  [TerrainClass.Open]: "open",
  [TerrainClass.Forest]: "forest",
  [TerrainClass.Urban]: "urban",
  [TerrainClass.Wetland]: "wetland",
  [TerrainClass.Rough]: "rough",
};

/** A land unit's mobility class. Aircraft, ships and installations have none: they never move over the ground, and asking is a bug. */
export function landMobility(unit: Pick<UnitState, "mobility">): MobilityClass {
  if (unit.mobility === null || unit.mobility === "sea") throw new Error("Only land units move over the ground.");
  return unit.mobility;
}

/** Land-cover key of a grid cell's terrain class, or null for water. */
export function terrainKeyOf(t: TerrainClass): TerrainKey | null {
  return t === TerrainClass.Water ? null : TERRAIN_KEY[t];
}

/*
 * Per-grid derived data, cached outside the world state. The grid and the
 * movement table are static for a run, so caching by object identity is safe
 * and does not affect determinism.
 */
const slopeCache = new WeakMap<TheaterGrid, Float64Array>();
const speedCache = new WeakMap<TheaterGrid, WeakMap<MobilityProfile, Float64Array>>();
const seaCache = new WeakMap<TheaterGrid, Float64Array>();

/**
 * Steepness of every land cell (rise over run), from the elevation of its land
 * neighbours. Water neighbours are left out so the sea floor next to a coast
 * does not count as a cliff. Cells are treated as squares of `cellSizeM`.
 */
export function slopeField(grid: TheaterGrid): Float64Array {
  let slope = slopeCache.get(grid);
  if (slope) return slope;
  const { cols, rows, elevation, terrain, cellSizeM } = grid;
  slope = new Float64Array(cols * rows);
  const isLand = (col: number, row: number) => col >= 0 && row >= 0 && col < cols && row < rows && terrain[row * cols + col] !== TerrainClass.Water;
  const z = (col: number, row: number) => elevation[row * cols + col]!;
  const gradient = (col: number, row: number, dc: number, dr: number): number => {
    const back = isLand(col - dc, row - dr);
    const ahead = isLand(col + dc, row + dr);
    if (back && ahead) return (z(col + dc, row + dr) - z(col - dc, row - dr)) / (2 * cellSizeM);
    if (ahead) return (z(col + dc, row + dr) - z(col, row)) / cellSizeM;
    if (back) return (z(col, row) - z(col - dc, row - dr)) / cellSizeM;
    return 0;
  };
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      if (!isLand(col, row)) continue;
      const gx = gradient(col, row, 1, 0);
      const gy = gradient(col, row, 0, 1);
      slope[row * cols + col] = Math.sqrt(gx * gx + gy * gy);
    }
  }
  slopeCache.set(grid, slope);
  return slope;
}

/**
 * March rate in every cell for one mobility class, km/h, before the unit's own
 * top speed is applied. 0 = impassable.
 * - A road cell moves at road speed whatever the ground (a road on water is a bridge);
 *   roads are graded, so slope does not slow them.
 * - Off road: the land-cover rate, scaled down linearly with slope to 0 at `maxSlope`.
 * - Water without a road is impassable.
 */
export function speedField(grid: TheaterGrid, profile: MobilityProfile): Float64Array {
  let byProfile = speedCache.get(grid);
  if (!byProfile) {
    byProfile = new WeakMap();
    speedCache.set(grid, byProfile);
  }
  let speed = byProfile.get(profile);
  if (speed) return speed;
  const slope = slopeField(grid);
  const n = grid.cols * grid.rows;
  speed = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const t = grid.terrain[i]!;
    if (grid.road[i]) speed[i] = profile.roadKph;
    else if (t === TerrainClass.Water) speed[i] = 0;
    else speed[i] = profile.terrainKph[TERRAIN_KEY[t]] * Math.max(0, 1 - slope[i]! / profile.maxSlope);
  }
  byProfile.set(profile, speed);
  return speed;
}

/**
 * Where ships can sail: no limit of its own on every water cell (a ship keeps
 * its own speed there, bridge or not), 0 on land. A ship's speed is applied
 * as the cap, as a land unit's top speed caps its march rates.
 */
export function seaField(grid: TheaterGrid): Float64Array {
  let sea = seaCache.get(grid);
  if (sea) return sea;
  const n = grid.cols * grid.rows;
  sea = new Float64Array(n);
  for (let i = 0; i < n; i++) sea[i] = grid.terrain[i] === TerrainClass.Water ? Infinity : 0;
  seaCache.set(grid, sea);
  return sea;
}

/**
 * Speed in every cell for a unit, km/h, before its own top speed caps it:
 * the march rates of its mobility class for a land unit (`speedField`), the
 * water for a ship (`seaField`).
 */
export function unitSpeedField(ctx: SimContext, grid: TheaterGrid, unit: Pick<UnitState, "mobility">): Float64Array {
  return unit.mobility === "sea" ? seaField(grid) : speedField(grid, ctx.movement[landMobility(unit)]);
}

/** Fastest a unit can go anywhere, km/h: its top speed, or less if its march rates never reach it. */
export function topSpeedKph(ctx: SimContext, unit: Pick<UnitState, "mobility" | "maxSpeedKph">): number {
  if (unit.mobility === "sea") return unit.maxSpeedKph;
  return Math.min(unit.maxSpeedKph, topProfileSpeedKph(ctx.movement[landMobility(unit)]));
}

/**
 * Speed for getting a unit off a cell it cannot normally cross, km/h: a land
 * unit's slowest rate (`crawlSpeedKph`); a ship's own speed (a quay, or a
 * sliver of coast the grid calls land).
 */
export function unitCrawlKph(ctx: SimContext, unit: Pick<UnitState, "mobility" | "maxSpeedKph">): number {
  if (unit.mobility === "sea") return unit.maxSpeedKph;
  return Math.min(crawlSpeedKph(ctx.movement[landMobility(unit)]), unit.maxSpeedKph);
}

/** Fastest rate a profile allows anywhere, km/h. */
export function topProfileSpeedKph(profile: MobilityProfile): number {
  return Math.max(profile.roadKph, ...Object.values(profile.terrainKph));
}

/** Slowest rate above zero a profile allows, km/h: used to get a unit off ground it cannot normally cross. */
export function crawlSpeedKph(profile: MobilityProfile): number {
  const positive = [profile.roadKph, ...Object.values(profile.terrainKph)].filter((v) => v > 0);
  return positive.length ? Math.min(...positive) : 1;
}

/**
 * March rate of a unit at a point, km/h (capped by its top speed); for a
 * ship, its speed on water and 0 on land. Without a grid, or outside it, a
 * land unit moves at its open-ground rate and a ship as if on open water.
 */
export function unitSpeedKphAt(ctx: SimContext, unit: Pick<UnitState, "mobility" | "maxSpeedKph">, p: GeoPoint): number {
  const index = ctx.grid ? cellIndexAt(ctx.grid, p) : -1;
  if (index < 0) return unit.mobility === "sea" ? unit.maxSpeedKph : Math.min(ctx.movement[landMobility(unit)].terrainKph.open, unit.maxSpeedKph);
  return Math.min(unitSpeedField(ctx, ctx.grid!, unit)[index]!, unit.maxSpeedKph);
}

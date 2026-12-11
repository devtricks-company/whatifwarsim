import { cellCenter, cellIndexAt, TerrainClass } from "@whatifsim/geo/grid";
import { distanceM } from "../core/geo";
import type { GeoPoint, SimContext, UnitState, WorldState } from "../core/types";
import { isShip } from "./status";

/**
 * Weight of a land unit, tonnes: what a landing ship or helicopters have to
 * lift. Null when the weight of any of its platforms is not known (it cannot
 * embark).
 */
export function unitWeightT(unit: Pick<UnitState, "elements">): number | null {
  let t = 0;
  for (const e of unit.elements) {
    if (e.count <= 0) continue;
    if (!(e.weightT !== undefined && e.weightT > 0)) return null;
    t += e.count * e.weightT;
  }
  return t;
}

/** The weight of the unit's heaviest platform left, tonnes (0 for none, or one whose weight is not known). */
export function heaviestPlatformT(unit: Pick<UnitState, "elements">): number {
  let t = 0;
  for (const e of unit.elements) if (e.count > 0) t = Math.max(t, e.weightT ?? 0);
  return t;
}

/** What one of the carrier's ships or helicopters can lift on its own, tonnes: the most any of its platforms left can (a platform is never split between two). */
export function craftLiftT(unit: Pick<UnitState, "elements">): number {
  let t = 0;
  for (const e of unit.elements) if (e.count > 0) t = Math.max(t, e.liftT ?? 0);
  return t;
}

/** Tonnes of land units the unit's ships (or helicopters) can carry (for the platforms it has left). */
export function liftCapacityT(unit: Pick<UnitState, "elements">): number {
  let t = 0;
  for (const e of unit.elements) t += e.count * (e.liftT ?? 0);
  return t;
}

/** Tonnes of land units the unit's ships (or helicopters) put ashore, or take aboard, per hour (for the platforms it has left). */
export function landingRateTPerHour(unit: Pick<UnitState, "elements">): number {
  let t = 0;
  for (const e of unit.elements) t += e.count * (e.landingTPerHour ?? 0);
  return t;
}

/** A ship unit that can carry troops: it has landing ships left. */
export function isLandingShip(unit: Pick<UnitState, "mobility" | "elements">): boolean {
  return isShip(unit) && liftCapacityT(unit) > 0;
}

/** A unit that can carry troops: a landing ship, or a transport helicopter flight, with platforms left that lift. */
export function isCarrier(unit: Pick<UnitState, "mobility" | "elements" | "flight">): boolean {
  return (isShip(unit) || unit.flight !== null) && liftCapacityT(unit) > 0;
}

/** Tonnes of the units aboard. */
export function embarkedWeightT(ship: Pick<UnitState, "embarked">): number {
  let t = 0;
  for (const u of ship.embarked) t += unitWeightT(u) ?? 0;
  return t;
}

/** Tonnes of room left aboard. */
export function roomAboardT(ship: Pick<UnitState, "elements" | "embarked">): number {
  return Math.max(0, liftCapacityT(ship) - embarkedWeightT(ship));
}

/** The ship (or flight) that has the unit aboard, or null if it is not aboard one. */
export function shipCarrying(world: Pick<WorldState, "units">, unitId: string): UnitState | null {
  return world.units.find((s) => s.embarked.some((u) => u.id === unitId)) ?? null;
}

/**
 * Where a ship at `from` puts troops ashore that are to go to `to`: the
 * centre of the land cell within the naval model's `shoreRangeM` of the
 * ship's cell (always including the eight around it) nearest the cell of
 * `to`; ties go to the one nearest the ship, then to the first from the
 * north-west. Null if there is no land in reach. Without a grid (or with a
 * point outside it), `to` itself, if it is within `shoreRangeM`. Distances
 * are counted in whole cells, so every machine picks the same beach.
 */
export function beachFor(ctx: SimContext, from: GeoPoint, to: GeoPoint): GeoPoint | null {
  const grid = ctx.grid;
  const here = grid ? cellIndexAt(grid, from) : -1;
  if (!grid || here < 0) return distanceM(from, to) <= ctx.naval.shoreRangeM ? { lon: to.lon, lat: to.lat } : null;
  const { cols, rows } = grid;
  const col = here % cols;
  const row = (here - col) / cols;
  const goal = cellIndexAt(grid, to);
  const goalCol = goal < 0 ? col : goal % cols;
  const goalRow = goal < 0 ? row : (goal - goalCol) / cols;
  const reach = Math.max(1.5, ctx.naval.shoreRangeM / grid.cellSizeM);
  const r = Math.floor(reach);
  let best: { c: number; rr: number; toGoal: number; toShip: number } | null = null;
  for (let dr = -r; dr <= r; dr++) {
    for (let dc = -r; dc <= r; dc++) {
      const toShip = dc * dc + dr * dr;
      if (toShip > reach * reach) continue;
      const c = col + dc;
      const rr = row + dr;
      if (c < 0 || rr < 0 || c >= cols || rr >= rows || grid.terrain[rr * cols + c] === TerrainClass.Water) continue;
      const toGoal = (c - goalCol) * (c - goalCol) + (rr - goalRow) * (rr - goalRow);
      if (best && (toGoal > best.toGoal || (toGoal === best.toGoal && toShip >= best.toShip))) continue;
      best = { c, rr, toGoal, toShip };
    }
  }
  if (!best) return null;
  const center = cellCenter(grid, best.c, best.rr);
  return { lon: center.lon, lat: center.lat };
}

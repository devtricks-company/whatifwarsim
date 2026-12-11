import { roundsLeft } from "../air/status";
import { distanceM, distanceToSegmentM } from "../core/geo";
import type { GeoPoint, MinefieldState, Order, SimContext, UnitState, WeaponMount, WorldState } from "../core/types";
import type { AvoidArea } from "../terrain/route";
import { isShip } from "./status";

/** A mine countermeasures unit: it has platforms that clear mines. It never sets mines off. */
export function isSweeper(unit: Pick<UnitState, "elements">): boolean {
  return unit.elements.some((e) => e.count > 0 && (e.sweepPerHour ?? 0) > 0);
}

/** Mines it can clear per hour in a minefield it is in. */
export function sweepRatePerHour(unit: Pick<UnitState, "elements">): number {
  let rate = 0;
  for (const e of unit.elements) rate += e.count * (e.sweepPerHour ?? 0);
  return rate;
}

/** The unit's mounts of mine weapons, with the element each is on, in element order. */
export function mineMounts(ctx: SimContext, unit: Pick<UnitState, "elements">): { element: UnitState["elements"][number]; mount: WeaponMount }[] {
  const mounts: { element: UnitState["elements"][number]; mount: WeaponMount }[] = [];
  for (const element of unit.elements) {
    if (element.count <= 0) continue;
    for (const mount of element.weapons) if (ctx.weapons[mount.weapon]?.mine) mounts.push({ element, mount });
  }
  return mounts;
}

/** Mines it carries, all weapons together (none counted as unlimited: mines always come in a counted load). */
export function minesAboard(ctx: SimContext, unit: Pick<UnitState, "elements">): number {
  let n = 0;
  for (const { mount } of mineMounts(ctx, unit)) {
    const left = roundsLeft(mount);
    if (Number.isFinite(left)) n += left;
  }
  return n;
}

/** Inside the minefield's circle. */
export function inMinefield(field: Pick<MinefieldState, "position" | "radiusM">, p: GeoPoint): boolean {
  return distanceM(field.position, p) <= field.radiusM;
}

/**
 * Enemy minefields the unit's route should keep out of: those its side knows
 * of. Only for ships that are not mine countermeasures vessels, which go
 * straight in.
 */
export function minefieldsToAvoid(world: Pick<WorldState, "minefields">, unit: Pick<UnitState, "side" | "mobility" | "elements">): AvoidArea[] {
  if (!isShip(unit) || isSweeper(unit)) return [];
  return world.minefields.filter((f) => f.side !== unit.side && f.discovered).map((f) => ({ position: f.position, radiusM: f.radiusM }));
}

/**
 * True when what is left of the order's route, from where the unit is now,
 * passes within `area` (whose route ends inside it, or that the unit is
 * inside already, do not count: it has to go in, or get out, either way).
 */
export function routeCrosses(unit: Pick<UnitState, "position">, order: Pick<Order, "path" | "next" | "to">, area: AvoidArea): boolean {
  if (distanceM(area.position, order.to) <= area.radiusM) return false;
  let from = unit.position;
  for (let i = Math.max(1, order.next); i < order.path.length; i++) {
    const to = order.path[i]!;
    if (distanceToSegmentM(area.position, from, to) <= area.radiusM) return true;
    from = to;
  }
  return false;
}

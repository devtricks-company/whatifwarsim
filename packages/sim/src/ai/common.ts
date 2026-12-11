import { strength } from "../combat/strength";
import { distanceM } from "../core/geo";
import type { AiModel, Contact, GeoPoint, SimContext, UnitState } from "../core/types";

/** Whether the unit is strong enough, not held down and not low on fuel: fit to go on the attack or move forward. */
export function fitToAttack(ctx: SimContext, doctrine: AiModel, unit: UnitState): boolean {
  if (strength(unit) < doctrine.minAttackStrength || unit.suppression > doctrine.maxAttackSuppression) return false;
  return unit.fuel === null || unit.fuel >= ctx.supply.lowLevel;
}

/**
 * Whether the unit fires from where it is: it has indirect-fire weapons (artillery, mortars) or missiles in flight
 * (air defence, coastal missile batteries, missile ships), so it is never sent after an enemy.
 */
export function firesFromWhereItIs(ctx: SimContext, unit: UnitState): boolean {
  return unit.elements.some((e) =>
    e.weapons.some((m) => {
      const w = ctx.weapons[m.weapon];
      return w?.indirect || w?.missile !== undefined;
    }),
  );
}

/** The longest reach of the unit's indirect-fire weapons (artillery, mortars) among its platforms left, metres; 0 if it has none. */
export function indirectRangeM(ctx: SimContext, unit: UnitState): number {
  let range = 0;
  for (const e of unit.elements) {
    if (e.count === 0) continue;
    for (const m of e.weapons) {
      const w = ctx.weapons[m.weapon];
      if (w?.indirect && !w.missile) range = Math.max(range, w.maxRangeM);
    }
  }
  return range;
}

export function middle(points: readonly GeoPoint[]): GeoPoint {
  let lon = 0;
  let lat = 0;
  for (const p of points) {
    lon += p.lon;
    lat += p.lat;
  }
  return { lon: lon / points.length, lat: lat / points.length };
}

export function nearest<T extends { position: GeoPoint }>(items: readonly T[], from: GeoPoint): T | undefined {
  return [...items].sort(byDistanceFrom(from))[0];
}

/** Nearest first; ties keep the list order (the sort is stable). */
export function byDistanceFrom(from: GeoPoint) {
  return (a: { position: GeoPoint } | Contact, b: { position: GeoPoint } | Contact) => distanceM(from, a.position) - distanceM(from, b.position);
}

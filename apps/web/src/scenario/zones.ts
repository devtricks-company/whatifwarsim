import type { BBox } from "@whatifsim/geo";
import type { GeoPoint, SideId } from "@whatifsim/sim";

/**
 * Where each side's default deploy zone ends and the other's begins, as a
 * share of the target area's width from its west edge: the attacker deploys
 * from the theater's west edge, the defender to its east edge, with a narrow
 * strip between the two.
 */
export const DEFAULT_ZONE_SPLIT = { attackerTo: 0.4, defenderFrom: 0.45 } as const;

/** Each side's deploy zone before any is drawn: the theater's full height, split at `DEFAULT_ZONE_SPLIT`. */
export function defaultZones(area: BBox, theater: BBox): Record<SideId, BBox> {
  const at = (f: number) => area.west + f * (area.east - area.west);
  return {
    attacker: { west: theater.west, south: theater.south, east: at(DEFAULT_ZONE_SPLIT.attackerTo), north: theater.north },
    defender: { west: at(DEFAULT_ZONE_SPLIT.defenderFrom), south: theater.south, east: theater.east, north: theater.north },
  };
}

/** True if the point is inside the zone (on its edge counts). */
export function inZone(zone: BBox, p: GeoPoint): boolean {
  return p.lon >= zone.west && p.lon <= zone.east && p.lat >= zone.south && p.lat <= zone.north;
}

/** The zone, grown just enough to hold every point. */
export function coverPoints(zone: BBox, points: readonly GeoPoint[]): BBox {
  const b = { ...zone };
  for (const p of points) {
    b.west = Math.min(b.west, p.lon);
    b.east = Math.max(b.east, p.lon);
    b.south = Math.min(b.south, p.lat);
    b.north = Math.max(b.north, p.lat);
  }
  return b;
}

/** The part of `box` inside `outer`, or null if they do not overlap. */
export function clampToBox(box: BBox, outer: BBox): BBox | null {
  const b = { west: Math.max(box.west, outer.west), south: Math.max(box.south, outer.south), east: Math.min(box.east, outer.east), north: Math.min(box.north, outer.north) };
  return b.west < b.east && b.south < b.north ? b : null;
}

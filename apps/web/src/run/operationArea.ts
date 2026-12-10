import { bboxSizeKm, type BBox } from "@whatifsim/geo";
import type { GeoPoint } from "@whatifsim/sim";

/** Box around the units and where they have been sent, with some margin: what the camera shows at the start of a run. */
export function operationBBox(units: readonly { position: GeoPoint; orders?: readonly { to: GeoPoint }[] }[]): BBox {
  const points = units.flatMap((u) => [u.position, ...(u.orders ?? []).map((o) => o.to)]);
  const lons = points.map((p) => p.lon);
  const lats = points.map((p) => p.lat);
  const padLon = Math.max(0.1, (Math.max(...lons) - Math.min(...lons)) * 0.15);
  const padLat = Math.max(0.1, (Math.max(...lats) - Math.min(...lats)) * 0.15);
  return {
    west: Math.max(-180, Math.min(...lons) - padLon),
    south: Math.max(-90, Math.min(...lats) - padLat),
    east: Math.min(180, Math.max(...lons) + padLon),
    north: Math.min(90, Math.max(...lats) + padLat),
  };
}

/**
 * Camera distance (metres) beyond which unit labels are hidden: three times the
 * size of the operation, so labels show at the run's starting view (about one
 * operation size away) and disappear once the operation shrinks to a small
 * patch of the screen, where nearby labels would pile on top of each other.
 */
export function labelMaxDistanceM(area: BBox): number {
  const { widthKm, heightKm } = bboxSizeKm(area);
  return Math.max(30_000, 3 * Math.hypot(widthKm, heightKm) * 1000);
}

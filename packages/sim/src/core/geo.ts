import type { GeoPoint } from "./types";

/** Mean Earth radius (IUGG), metres. */
export const EARTH_RADIUS_M = 6_371_008.8;

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Great-circle distance in metres. */
export function distanceM(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Point a fraction `f` (0–1) of the way from `a` to `b` along the great circle. */
export function interpolateGreatCircle(a: GeoPoint, b: GeoPoint, f: number): GeoPoint {
  const lat1 = toRad(a.lat);
  const lon1 = toRad(a.lon);
  const lat2 = toRad(b.lat);
  const lon2 = toRad(b.lon);
  const d = distanceM(a, b) / EARTH_RADIUS_M;
  if (d < 1e-12) return { lon: a.lon, lat: a.lat };
  const s = Math.sin(d);
  const wa = Math.sin((1 - f) * d) / s;
  const wb = Math.sin(f * d) / s;
  const x = wa * Math.cos(lat1) * Math.cos(lon1) + wb * Math.cos(lat2) * Math.cos(lon2);
  const y = wa * Math.cos(lat1) * Math.sin(lon1) + wb * Math.cos(lat2) * Math.sin(lon2);
  const z = wa * Math.sin(lat1) + wb * Math.sin(lat2);
  return { lon: toDeg(Math.atan2(y, x)), lat: toDeg(Math.atan2(z, Math.sqrt(x * x + y * y))) };
}

/**
 * Shortest distance from `p` to the segment from `a` to `b`, metres, on a
 * flat projection centred on `p`: close enough over the few tens of
 * kilometres of a theater.
 */
export function distanceToSegmentM(p: GeoPoint, a: GeoPoint, b: GeoPoint): number {
  const k = Math.cos(toRad(p.lat));
  const mPerDeg = (EARTH_RADIUS_M * Math.PI) / 180;
  const ax = (a.lon - p.lon) * k * mPerDeg;
  const ay = (a.lat - p.lat) * mPerDeg;
  const bx = (b.lon - p.lon) * k * mPerDeg;
  const by = (b.lat - p.lat) * mPerDeg;
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / len2)) : 0;
  const x = ax + t * dx;
  const y = ay + t * dy;
  return Math.sqrt(x * x + y * y);
}

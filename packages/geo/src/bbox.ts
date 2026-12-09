export interface LonLat {
  lon: number;
  lat: number;
}

/** Geographic bounding box in degrees. `west` < `east` (antimeridian crossing not supported yet). */
export interface BBox {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Mean Earth radius (IUGG), km. */
export const EARTH_RADIUS_KM = 6371.0088;
const KM_PER_DEG_LAT = 111.32;

const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in km. */
export function haversineKm(a: LonLat, b: LonLat): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

export function bboxFromPoints(points: readonly LonLat[]): BBox {
  if (points.length === 0) throw new Error("bboxFromPoints needs at least one point");
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const p of points) {
    west = Math.min(west, p.lon);
    east = Math.max(east, p.lon);
    south = Math.min(south, p.lat);
    north = Math.max(north, p.lat);
  }
  return { west, south, east, north };
}

export function bboxCenter(b: BBox): LonLat {
  return { lon: (b.west + b.east) / 2, lat: (b.south + b.north) / 2 };
}

/** Approximate width (at the middle latitude) and height of a box, in km. */
export function bboxSizeKm(b: BBox): { widthKm: number; heightKm: number } {
  const midLat = (b.south + b.north) / 2;
  return {
    widthKm: haversineKm({ lon: b.west, lat: midLat }, { lon: b.east, lat: midLat }),
    heightKm: haversineKm({ lon: b.west, lat: b.south }, { lon: b.west, lat: b.north }),
  };
}

/** Grow a box by `km` on every side (used to derive a theater from a target area). */
export function expandBBoxKm(b: BBox, km: number): BBox {
  const midLat = (b.south + b.north) / 2;
  const dLat = km / KM_PER_DEG_LAT;
  const dLon = km / (KM_PER_DEG_LAT * Math.max(0.01, Math.cos(toRad(midLat))));
  return {
    west: Math.max(-180, b.west - dLon),
    east: Math.min(180, b.east + dLon),
    south: Math.max(-90, b.south - dLat),
    north: Math.min(90, b.north + dLat),
  };
}

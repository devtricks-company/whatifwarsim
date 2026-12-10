import { bboxFromPoints, bboxSizeKm, expandBBoxKm, planGrid, type BBox, type GridPlan, type LonLat } from "@whatifsim/geo";

/** Margin options for deriving the theater from the target area, km. */
export const MARGIN_KM = { min: 10, max: 300, step: 10, default: 50 } as const;
/** Largest theater side that can be baked sensibly (grid cells would get too coarse). */
export const MAX_THEATER_KM = 1500;
/** Smaller drags are treated as clicks. */
const MIN_TARGET_KM = 1;

export type TargetAreaResult = { ok: true; bbox: BBox } | { ok: false; error: string };

/** Turn the two corners of a drag into a target area, or explain why it can't be one. */
export function targetAreaFromCorners(a: LonLat, b: LonLat): TargetAreaResult {
  if (Math.abs(a.lon - b.lon) > 180) {
    return { ok: false, error: "Areas that cross the 180° meridian are not supported yet." };
  }
  const bbox = bboxFromPoints([a, b]);
  const { widthKm, heightKm } = bboxSizeKm(bbox);
  if (widthKm < MIN_TARGET_KM || heightKm < MIN_TARGET_KM) {
    return { ok: false, error: "Drag to draw a box at least 1 km on each side." };
  }
  if (widthKm > MAX_THEATER_KM || heightKm > MAX_THEATER_KM) {
    return { ok: false, error: `That area is ${formatKm(widthKm)} × ${formatKm(heightKm)} km. The limit is ${MAX_THEATER_KM} km per side.` };
  }
  return { ok: true, bbox };
}

export interface TheaterInfo {
  theater: BBox;
  widthKm: number;
  heightKm: number;
  plan: GridPlan;
  /** Set when the theater is too large to bake. */
  error: string | null;
}

export function deriveTheater(target: BBox, marginKm: number): TheaterInfo {
  const theater = expandBBoxKm(target, marginKm);
  const { widthKm, heightKm } = bboxSizeKm(theater);
  const tooLarge = widthKm > MAX_THEATER_KM || heightKm > MAX_THEATER_KM;
  const crossesEdge = theater.west <= -180 || theater.east >= 180;
  return {
    theater,
    widthKm,
    heightKm,
    plan: planGrid(theater),
    error: tooLarge
      ? `The theater is ${formatKm(widthKm)} × ${formatKm(heightKm)} km; the limit is ${MAX_THEATER_KM} km per side. Reduce the margin or draw a smaller target area.`
      : crossesEdge
        ? "The theater reaches the 180° meridian, which is not supported yet. Reduce the margin."
        : null,
  };
}

export function formatKm(km: number): string {
  return km >= 100 ? Math.round(km).toLocaleString("en-US") : km.toFixed(1);
}

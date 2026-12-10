import type { BBox } from "../bbox";
import { countTilesForBBox } from "../tiles";

/** Ground resolution of a 256 px web-mercator tile at zoom 0 on the equator, metres per pixel. */
const EQUATOR_M_PER_PX_Z0 = 156_543.033_928_041;

export interface ZoomLimits {
  /** Highest zoom the source offers. */
  maxZoom: number;
  /** Most tiles to fetch; the zoom is lowered until the theater fits. */
  maxTiles: number;
}

/**
 * Elevation zoom: the lowest zoom whose 256 px tiles have pixels no larger
 * than half a grid cell (so each cell is sampled from real detail), capped by
 * the source's maximum zoom and the tile budget.
 */
export function chooseElevationZoom(bbox: BBox, cellSizeM: number, { maxZoom, maxTiles }: ZoomLimits): number {
  const midLat = (bbox.south + bbox.north) / 2;
  const mPerPxZ0 = EQUATOR_M_PER_PX_Z0 * Math.cos((midLat * Math.PI) / 180);
  const wanted = Math.ceil(Math.log2(mPerPxZ0 / Math.max(1, cellSizeM / 2)));
  return fitTileBudget(bbox, clamp(wanted, 0, maxZoom), maxTiles);
}

/**
 * Vector zoom: one level above the elevation zoom. Vector tiles are
 * generalised by zoom, so a higher zoom keeps more land cover and minor roads.
 */
export function chooseVectorZoom(bbox: BBox, elevationZoom: number, { maxZoom, maxTiles }: ZoomLimits): number {
  return fitTileBudget(bbox, clamp(elevationZoom + 1, 0, maxZoom), maxTiles);
}

function fitTileBudget(bbox: BBox, zoom: number, maxTiles: number): number {
  let z = zoom;
  while (z > 0 && countTilesForBBox(bbox, z) > maxTiles) z--;
  return z;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

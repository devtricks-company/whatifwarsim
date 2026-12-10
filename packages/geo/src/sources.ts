import type { BBox } from "./bbox";
import type { BakeProgress, CancelSignal } from "./bake/bakeTheater";
import type { GridPlan, TheaterGrid } from "./grid";

/** AWS Open Data Terrain Tiles, Terrarium encoding (free, global). */
export const TERRARIUM_TILE_URL = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png";
export const TERRARIUM_ATTRIBUTION = "Terrain Tiles: Mapzen / AWS Open Data (SRTM, GMTED, ETOPO1 and others)";

/** OpenFreeMap vector tiles (OpenMapTiles schema) – water, land cover, roads, buildings. */
export const OPENFREEMAP_TILEJSON_URL = "https://tiles.openfreemap.org/planet";
export const OPENFREEMAP_ATTRIBUTION = "OpenFreeMap © OpenMapTiles, data © OpenStreetMap contributors";

export interface TerrainBakeOptions {
  onProgress?: (progress: BakeProgress) => void;
  signal?: CancelSignal;
}

/**
 * Something that can bake a theater into a simulation grid. The default
 * (`createWebTerrainSource`) fetches Terrarium elevation tiles and vector tiles
 * for the box and rasterises them into the grid.
 */
export interface TerrainSource {
  readonly attribution: string[];
  bake(bbox: BBox, plan: GridPlan, options?: TerrainBakeOptions): Promise<TheaterGrid>;
}

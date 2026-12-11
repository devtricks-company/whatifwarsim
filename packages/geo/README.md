# @whatifsim/geo

Turns the real-world area of a scenario (the **theater**) into the grid the simulation runs on.

When a user selects a theater, it is "baked" once into a `TheaterGrid` (cells of roughly 250 m–1 km, at most ~300×300) and stored inside the scenario, so every run is reproducible and works offline.

| Layer | Default source (milestone 1) |
|---|---|
| Elevation | AWS Open Data Terrain Tiles (Terrarium PNG), decoded in the browser |
| Water / land, land cover, roads, urban areas | OpenMapTiles-schema vector tiles (e.g. OpenFreeMap), rasterised into the grid |

Sources sit behind the `TerrainSource` interface so they can be swapped (self-hosted tiles, other datasets).

## Contents

```
src/bbox.ts       bounding boxes, distances, expanding a target area into a theater
src/tiles.ts      web-mercator tile maths (which tiles cover a theater)
src/terrarium.ts  decoding Terrarium elevation pixels
src/grid.ts       TheaterGrid type, grid sizing, cell ↔ lon/lat
src/sources.ts    TerrainSource interface and default tile URLs
src/borders.ts    country borders from a vector tile (the web app draws them on the globe)
src/bake/         bakeTheater(): tile zoom choice, elevation mosaic + bilinear sampling,
                  vector tile decoding (OpenMapTiles schema), polygon/road rasterising,
                  grid summary, createWebTerrainSource()
```

Baking takes the network and PNG decoding as an injected `BakeIO`, so the same code runs in the browser (a Web Worker with `fetch` + `OffscreenCanvas`), in Node and in tests. Results do not depend on the order tiles arrive in.

How the grid is filled:

- **Elevation:** Terrarium tiles at the lowest zoom whose pixels are at most half a cell (capped at 64 tiles), sampled bilinearly at each cell centre. Sea cells keep their (negative) bathymetry. Where the elevation data and the map's coastline disagree, a coastal land cell can sample sea floor; such a cell is raised to the lowest of its inland neighbours, never above sea level, so real depressions (Dead Sea shore, polders) stay below sea level.
- **Terrain class:** water, `landcover` (wood → forest, wetland, rock/sand/ice → rough) and `landuse` (residential, commercial, industrial, retail → urban) polygons, filled by cell centre. Where they overlap: water > urban > wetland > forest > rough > open.
- **Roads:** `transportation` motorway, trunk, primary, secondary and tertiary lines, traced cell by cell.

Vector tiles are generalised by zoom, so large theaters (coarse zooms) keep less land cover and fewer minor roads.

Known limitation for now: bounding boxes that cross the antimeridian (±180°) are not supported.

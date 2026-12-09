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
```

Known limitation for now: bounding boxes that cross the antimeridian (±180°) are not supported.

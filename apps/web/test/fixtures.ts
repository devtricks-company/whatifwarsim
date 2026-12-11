import { TerrainClass, type BBox, type TheaterGrid } from "@whatifsim/geo";
import { DEFAULT_DEMO_AREA } from "../src/scenario";

/** A grid over `bbox`, 40 × 15 cells, with sea along its north, south and west edges (rows 0–3 and 11–14, columns 0–4). */
export function coastalGrid(bbox: BBox = DEFAULT_DEMO_AREA): TheaterGrid {
  const cols = 40;
  const rows = 15;
  const terrain = Array.from({ length: cols * rows }, (_, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    return r < 4 || r > 10 || c < 5 ? TerrainClass.Water : TerrainClass.Open;
  }) as TerrainClass[];
  return {
    bbox: { ...bbox },
    cols,
    rows,
    cellSizeM: 1800,
    terrain,
    road: new Array<number>(cols * rows).fill(0),
    elevation: new Array<number>(cols * rows).fill(10),
    attribution: [],
  };
}

/** Centre of a cell of a 40 × 15 grid over `bbox`. */
export function cell(col: number, row: number, bbox: BBox = DEFAULT_DEMO_AREA) {
  return { lon: bbox.west + ((col + 0.5) / 40) * (bbox.east - bbox.west), lat: bbox.north - ((row + 0.5) / 15) * (bbox.north - bbox.south) };
}


import { TerrainClass, type TheaterGrid } from "@whatifsim/geo";

type Rgba = readonly [number, number, number, number];

/** Overlay colours per terrain class. Open ground is left transparent so the map shows through. */
export const TERRAIN_COLORS: Record<TerrainClass, Rgba> = {
  [TerrainClass.Water]: [43, 108, 176, 150],
  [TerrainClass.Open]: [0, 0, 0, 0],
  [TerrainClass.Forest]: [47, 133, 90, 180],
  [TerrainClass.Urban]: [221, 107, 32, 200],
  [TerrainClass.Wetland]: [49, 151, 149, 180],
  [TerrainClass.Rough]: [160, 174, 192, 180],
};
export const ROAD_COLOR: Rgba = [246, 224, 94, 230];

export const TERRAIN_LEGEND: { label: string; color: Rgba }[] = [
  { label: "Water", color: TERRAIN_COLORS[TerrainClass.Water] },
  { label: "Urban", color: TERRAIN_COLORS[TerrainClass.Urban] },
  { label: "Forest", color: TERRAIN_COLORS[TerrainClass.Forest] },
  { label: "Wetland", color: TERRAIN_COLORS[TerrainClass.Wetland] },
  { label: "Rough", color: TERRAIN_COLORS[TerrainClass.Rough] },
  { label: "Road", color: ROAD_COLOR },
];

export function cssColor([r, g, b, a]: Rgba): string {
  return `rgba(${r}, ${g}, ${b}, ${Math.max(a, 160) / 255})`;
}

/** One pixel per grid cell, north-up. */
export function renderGridCanvas(grid: TheaterGrid): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = grid.cols;
  canvas.height = grid.rows;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available");
  const img = ctx.createImageData(grid.cols, grid.rows);
  for (let i = 0; i < grid.cols * grid.rows; i++) {
    const color = grid.road[i] ? ROAD_COLOR : TERRAIN_COLORS[grid.terrain[i]!];
    img.data.set(color, i * 4);
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

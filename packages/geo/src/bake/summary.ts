import { TerrainClass, type TheaterGrid } from "../grid";

export interface GridSummary {
  cells: number;
  /** Share of cells per terrain class, 0–1. */
  share: Record<keyof typeof TerrainClass, number>;
  roadCells: number;
  /** Lowest and highest land (non-water) elevation, metres; null if the theater is all water. */
  landElevation: { min: number; max: number } | null;
}

/** Headline numbers about a baked grid, for the editor and tests. */
export function summarizeGrid(grid: Pick<TheaterGrid, "terrain" | "road" | "elevation">): GridSummary {
  const cells = grid.terrain.length;
  const counts = new Map<TerrainClass, number>();
  let roadCells = 0;
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < cells; i++) {
    const t = grid.terrain[i]!;
    counts.set(t, (counts.get(t) ?? 0) + 1);
    if (grid.road[i]) roadCells++;
    if (t !== TerrainClass.Water) {
      const h = grid.elevation[i]!;
      if (h < min) min = h;
      if (h > max) max = h;
    }
  }
  const share = Object.fromEntries(
    (Object.keys(TerrainClass) as (keyof typeof TerrainClass)[]).map((name) => [name, cells ? (counts.get(TerrainClass[name]) ?? 0) / cells : 0]),
  ) as GridSummary["share"];
  return { cells, share, roadCells, landElevation: Number.isFinite(min) ? { min, max } : null };
}

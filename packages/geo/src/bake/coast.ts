import { TerrainClass } from "../grid";

/**
 * Raise coastal land cells that came out below sea level.
 *
 * Elevation tiles and map data draw the coastline differently, so a cell the
 * map calls land can sample sea-floor depth (e.g. −200 m on a steep coast). A
 * land cell next to water that is below sea level is raised to the lowest of
 * its inland neighbours (land cells not next to water), but never above sea
 * level; with no inland neighbour it is raised to sea level. Real depressions
 * (the Dead Sea shore, polders) keep their depth, because their inland
 * neighbours are below sea level too.
 *
 * Only coastal cells change and their floor comes only from inland cells, so
 * the result does not depend on the order cells are visited. Returns the number
 * of cells raised.
 */
export function raiseCoastalLand(elevation: number[], terrain: ArrayLike<number>, cols: number, rows: number): number {
  const isWater = (col: number, row: number) => terrain[row * cols + col] === TerrainClass.Water;
  const touchesWater = (col: number, row: number) => {
    for (const [dc, dr] of NEIGHBOURS) {
      const c = col + dc;
      const r = row + dr;
      if (c >= 0 && r >= 0 && c < cols && r < rows && isWater(c, r)) return true;
    }
    return false;
  };

  let raised = 0;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const i = row * cols + col;
      if (isWater(col, row) || elevation[i]! >= 0 || !touchesWater(col, row)) continue;
      let lowestInland = Infinity;
      for (const [dc, dr] of NEIGHBOURS) {
        const c = col + dc;
        const r = row + dr;
        if (c < 0 || r < 0 || c >= cols || r >= rows || isWater(c, r) || touchesWater(c, r)) continue;
        lowestInland = Math.min(lowestInland, elevation[r * cols + c]!);
      }
      const floor = Math.min(0, lowestInland);
      if (elevation[i]! < floor) {
        elevation[i] = floor;
        raised++;
      }
    }
  }
  return raised;
}

const NEIGHBOURS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

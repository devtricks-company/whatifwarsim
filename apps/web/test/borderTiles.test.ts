import { describe, expect, it } from "vitest";
import { BORDER_TILE_SIZE, borderSource, borderTileLines, WORLD_TILE_LEVELS } from "../src/globe/borderTiles";

describe("borderSource", () => {
  it("draws the first few levels from the world tile", () => {
    expect(borderSource(0, 0, 0, 14)).toEqual({ z: 0, x: 0, y: 0, scale: 1, col: 0, row: 0 });
    expect(borderSource(3, 1, WORLD_TILE_LEVELS - 1, 14)).toEqual({ z: 0, x: 0, y: 0, scale: 4, col: 3, row: 1 });
  });

  it("uses the same tile where vector tiles go that deep", () => {
    expect(borderSource(585, 406, 10, 14)).toEqual({ z: 10, x: 585, y: 406, scale: 1, col: 0, row: 0 });
    expect(borderSource(5, 3, WORLD_TILE_LEVELS, 14).z).toBe(WORLD_TILE_LEVELS);
  });

  it("draws deeper tiles from their ancestor at the deepest vector zoom", () => {
    // Level 16 tile (37450, 25990) lies in zoom-14 tile (9362, 6497), at column 2, row 2 of 4.
    expect(borderSource(37450, 25990, 16, 14)).toEqual({ z: 14, x: 9362, y: 6497, scale: 4, col: 2, row: 2 });
  });
});

describe("borderTileLines", () => {
  const S = BORDER_TILE_SIZE;
  const across = { disputed: false, points: [0, 0.5, 1, 0.5] };
  const topLeft = { disputed: true, points: [0.1, 0.1, 0.2, 0.2] };

  it("scales lines to tile pixels", () => {
    expect(borderTileLines([across, topLeft], { z: 5, x: 1, y: 1, scale: 1, col: 0, row: 0 })).toEqual([
      { disputed: false, points: [0, S / 2, S, S / 2] },
      { disputed: true, points: [0.1 * S, 0.1 * S, 0.2 * S, 0.2 * S] },
    ]);
  });

  it("keeps only the lines that cross a part of the source tile", () => {
    // Bottom-right quarter: the middle line runs along its top edge, the top-left line is far away.
    const lines = borderTileLines([across, topLeft], { z: 0, x: 0, y: 0, scale: 2, col: 1, row: 1 });
    expect(lines).toEqual([{ disputed: false, points: [-S, 0, S, 0] }]);
  });
});

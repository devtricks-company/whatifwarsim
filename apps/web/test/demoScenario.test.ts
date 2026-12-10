import { cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo";
import { describe, expect, it } from "vitest";
import { createDemoWorld, DEFAULT_DEMO_AREA, nearestLand } from "../src/run/demoScenario";
import { MOVEMENT_TABLE } from "../src/run/movementTable";

/** The demo area as a grid with sea along the north, south and west edges. */
function coastalGrid(): TheaterGrid {
  const cols = 40;
  const rows = 15;
  const terrain = Array.from({ length: cols * rows }, (_, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    return r < 4 || r > 10 || c < 5 ? TerrainClass.Water : TerrainClass.Open;
  }) as TerrainClass[];
  return {
    bbox: { ...DEFAULT_DEMO_AREA },
    cols,
    rows,
    cellSizeM: 1800,
    terrain,
    road: new Array<number>(cols * rows).fill(0),
    elevation: new Array<number>(cols * rows).fill(10),
    attribution: [],
  };
}

const onLand = (grid: TheaterGrid, p: { lon: number; lat: number }) => grid.terrain[cellIndexAt(grid, p)] !== TerrainClass.Water;

describe("demo scenario", () => {
  it("places every unit and destination on land when there is a grid", () => {
    const grid = coastalGrid();
    const world = createDemoWorld({ grid, movement: MOVEMENT_TABLE });
    expect(world.units).toHaveLength(5);
    for (const u of world.units) {
      expect(onLand(grid, u.position)).toBe(true);
      for (const o of u.orders) {
        expect(onLand(grid, o.to)).toBe(true);
        expect(o.blocked).toBe(false);
      }
    }
  });

  it("starts the attackers with orders and leaves the defenders holding", () => {
    const world = createDemoWorld({ grid: null, movement: MOVEMENT_TABLE });
    const ordered = Object.fromEntries(world.units.map((u) => [u.id, u.orders.length]));
    expect(ordered).toEqual({ "a-armour": 1, "a-recon": 1, "a-infantry": 1, "d-armour": 0, "d-infantry": 0 });
    expect(new Set(world.units.map((u) => u.mobility))).toEqual(new Set(["tracked", "wheeled", "foot"]));
  });

  it("leaves points that are already on land where they are", () => {
    const grid = coastalGrid();
    const land = { lon: 25.0, lat: 35.2 };
    expect(onLand(grid, land)).toBe(true);
    expect(nearestLand(grid, land)).toBe(land);
    expect(nearestLand(null, { lon: 0, lat: 0 })).toEqual({ lon: 0, lat: 0 });
  });
});

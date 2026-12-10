import { cellCenter, cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo";
import { applyCommand, createWorld, type GeoPoint, type SideId, type SimContext, type WorldState } from "@whatifsim/sim";
import { platformProfile } from "./simRules";

export interface DemoArea {
  west: number;
  south: number;
  east: number;
  north: number;
}

/** Used until a target area is drawn: central Crete. */
export const DEFAULT_DEMO_AREA: DemoArea = { west: 24.6, south: 35.05, east: 25.4, north: 35.35 };

export const DEMO_SEED = 1;

interface DemoUnit {
  id: string;
  side: SideId;
  name: string;
  /** Generic land platform in packages/data: decides how it moves, how visible it is and what it sees with. */
  platform: string;
  position: GeoPoint;
  to?: GeoPoint;
}

/**
 * Placeholder scenario for trying out orders, movement and fog of war: three
 * attacker units (armour, wheeled recon, infantry) start on the west side of
 * the area with orders to cross it, and two defender units hold near the
 * middle. With a baked grid, every unit and destination is moved onto the
 * nearest land. Real forces come with the full editor (milestone 4).
 */
export function createDemoWorld(ctx: SimContext, area: DemoArea = DEFAULT_DEMO_AREA, seed = DEMO_SEED): WorldState {
  const point = (fx: number, fy: number) =>
    nearestLand(ctx.grid, { lon: area.west + fx * (area.east - area.west), lat: area.south + fy * (area.north - area.south) });

  const units: DemoUnit[] = [
    { id: "a-armour", side: "attacker", name: "Attacker armour", platform: "generic-mbt", position: point(0.08, 0.65), to: point(0.88, 0.6) },
    { id: "a-recon", side: "attacker", name: "Attacker recon", platform: "generic-recon-vehicle", position: point(0.08, 0.45), to: point(0.92, 0.45) },
    { id: "a-infantry", side: "attacker", name: "Attacker infantry", platform: "generic-infantry-squad", position: point(0.1, 0.3), to: point(0.4, 0.35) },
    { id: "d-armour", side: "defender", name: "Defender armour", platform: "generic-mbt", position: point(0.6, 0.6) },
    { id: "d-infantry", side: "defender", name: "Defender infantry", platform: "generic-infantry-squad", position: point(0.55, 0.35) },
  ];

  const world = createWorld({
    seed,
    units: units.map((u) => ({ id: u.id, side: u.side, name: u.name, position: u.position, ...platformProfile(u.platform) })),
  });
  for (const u of units) {
    if (u.to) applyCommand(world, ctx, { kind: "setOrders", unit: u.id, orders: [{ kind: "move", to: u.to }] });
  }
  return world;
}

/**
 * The point itself if it is on land (or there is no grid, or it is outside it),
 * otherwise the centre of the nearest land cell.
 */
export function nearestLand(grid: TheaterGrid | null, p: GeoPoint): GeoPoint {
  if (!grid) return p;
  const index = cellIndexAt(grid, p);
  if (index < 0 || grid.terrain[index] !== TerrainClass.Water) return p;
  const col = index % grid.cols;
  const row = (index - col) / grid.cols;
  for (let r = 1; r < Math.max(grid.cols, grid.rows); r++) {
    let best: { col: number; row: number; d2: number } | null = null;
    for (let dr = -r; dr <= r; dr++) {
      for (let dc = -r; dc <= r; dc++) {
        if (Math.max(Math.abs(dc), Math.abs(dr)) !== r) continue;
        const c = col + dc;
        const rr = row + dr;
        if (c < 0 || rr < 0 || c >= grid.cols || rr >= grid.rows) continue;
        if (grid.terrain[rr * grid.cols + c] === TerrainClass.Water) continue;
        const d2 = dc * dc + dr * dr;
        if (!best || d2 < best.d2) best = { col: c, row: rr, d2 };
      }
    }
    if (best) {
      const center = cellCenter(grid, best.col, best.row);
      return { lon: center.lon, lat: center.lat };
    }
  }
  return p;
}

import { cellCenter, cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo";
import { applyCommand, createWorld, type GeoPoint, type SideId, type SimContext, type WorldState } from "@whatifsim/sim";
import { templateUnit } from "./simRules";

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
  /** Unit template in packages/data: its platforms decide how it moves, fights, is seen and sees. */
  template: string;
  /** Where a land unit starts; a flight's base. */
  position: GeoPoint;
  /** Land units: where it is sent at H-hour. */
  to?: GeoPoint;
  /** Flights: where it patrols from H-hour. */
  patrol?: GeoPoint;
}

/**
 * Placeholder scenario for trying out orders, fog of war, combat and air. The
 * attacker (an armoured company, a mechanised infantry company, a recon
 * platoon and an artillery battery) starts on the west side of the area: the
 * armour and infantry advance on the two defending units near the middle,
 * the recon screens ahead and the artillery stays back within range. The
 * defender (a tank platoon and a mechanised infantry company) holds, covered
 * by a SAM battery further back.
 *
 * Each side has a supply depot near its own edge of the area and a supply
 * platoon parked by its rearmost fighting unit (the attacker's artillery, the
 * defender's SAM battery), to refill fuel and ammunition; send the platoon to
 * the depot to reload it.
 *
 * In the air, each side has a fighter flight patrolling over its own half,
 * close enough for their missiles to reach each other; the attacker also has
 * a strike flight waiting at its base for the player to send it. Each side's
 * airbase lies outside the area, beyond its own edge.
 *
 * The computer plays the defender (a basic defence: it holds its positions,
 * engages attackers that come near, falls back when broken and keeps its
 * units supplied); the player can take it over at any time.
 *
 * Units fire at whatever enemy their side sees in range. With a baked grid,
 * every land unit and destination is moved onto the nearest land. Real forces
 * come with the full editor (milestone 4).
 */
export function createDemoWorld(ctx: SimContext, area: DemoArea = DEFAULT_DEMO_AREA, seed = DEMO_SEED): WorldState {
  const at = (fx: number, fy: number): GeoPoint => ({ lon: area.west + fx * (area.east - area.west), lat: area.south + fy * (area.north - area.south) });
  const point = (fx: number, fy: number) => nearestLand(ctx.grid, at(fx, fy));
  /** An airbase level with the middle of the area, `fx` of its width from the west edge (outside it below 0 or above 1). */
  const base = (fx: number) => at(fx, 0.5);

  const units: DemoUnit[] = [
    { id: "a-armour", side: "attacker", name: "Attacker armour", template: "generic-armor-company", position: point(0.08, 0.65), to: point(0.62, 0.62) },
    { id: "a-recon", side: "attacker", name: "Attacker recon", template: "generic-recon-platoon", position: point(0.08, 0.45), to: point(0.45, 0.48) },
    { id: "a-infantry", side: "attacker", name: "Attacker mech infantry", template: "generic-mech-infantry-company", position: point(0.1, 0.3), to: point(0.57, 0.37) },
    { id: "a-artillery", side: "attacker", name: "Attacker artillery", template: "generic-artillery-battery", position: point(0.3, 0.5) },
    { id: "d-armour", side: "defender", name: "Defender armour", template: "generic-tank-platoon", position: point(0.6, 0.6) },
    { id: "d-infantry", side: "defender", name: "Defender mech infantry", template: "generic-mech-infantry-company", position: point(0.55, 0.35) },
    { id: "d-sam", side: "defender", name: "Defender SAM battery", template: "generic-sam-battery", position: point(0.72, 0.5) },
    { id: "a-supply", side: "attacker", name: "Attacker supply platoon", template: "generic-supply-platoon", position: point(0.3, 0.53) },
    { id: "a-depot", side: "attacker", name: "Attacker supply depot", template: "generic-supply-depot", position: point(0.03, 0.5) },
    { id: "d-supply", side: "defender", name: "Defender supply platoon", template: "generic-supply-platoon", position: point(0.72, 0.53) },
    { id: "d-depot", side: "defender", name: "Defender supply depot", template: "generic-supply-depot", position: point(0.97, 0.5) },
    { id: "a-fighters", side: "attacker", name: "Attacker fighters", template: "generic-fighter-flight", position: base(-0.3), patrol: point(0.15, 0.5) },
    { id: "a-strike", side: "attacker", name: "Attacker strike aircraft", template: "generic-strike-flight", position: base(-0.3) },
    { id: "d-fighters", side: "defender", name: "Defender fighters", template: "generic-fighter-flight", position: base(1.3), patrol: point(0.8, 0.5) },
  ];

  const world = createWorld({
    seed,
    units: units.map((u) => {
      const { flight, ...profile } = templateUnit(u.template);
      return { id: u.id, side: u.side, name: u.name, position: u.position, ...profile, flight: flight ? { ...flight, base: u.position } : null };
    }),
  });
  applyCommand(world, ctx, { kind: "setAi", side: "defender", enabled: true });
  for (const u of units) {
    if (u.to) applyCommand(world, ctx, { kind: "setOrders", unit: u.id, orders: [{ kind: "move", to: u.to }] });
    if (u.patrol) applyCommand(world, ctx, { kind: "setOrders", unit: u.id, orders: [{ kind: "patrol", to: u.patrol }] });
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

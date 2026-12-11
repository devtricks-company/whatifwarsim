import { cellCenter, cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo";
import { applyCommand, createWorld, distanceM, interpolateGreatCircle, type GeoPoint, type SideId, type SimContext, type WorldState } from "@whatifsim/sim";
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
  /** Where a land unit or ship starts; a flight's base. */
  position: GeoPoint;
  /** Land units and ships: where it is sent at H-hour. */
  to?: GeoPoint;
  /** Ships with mines: where it lays them from H-hour, before sailing to `to`. */
  layMinesAt?: GeoPoint;
  /** Flights: where it patrols from H-hour. */
  patrol?: GeoPoint;
  /** Landing ships: the land units aboard at the start, in the order they land. */
  aboard?: { id: string; name: string; template: string }[];
  /** Landing ships: where its troops are to go, landed from H-hour on the shore nearest it. */
  landAt?: GeoPoint;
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
 * At sea (only with a baked theater that has a sea of at least
 * `MIN_SEA_KM2`), each side has a naval base on the stretch of that sea's
 * coast nearest its own side, and its ships start on the open water off it:
 * the attacker's surface action group of two frigates and, a little ahead of
 * it, a squadron of three fast attack craft, all sent at H-hour toward the
 * defender's frigate, which waits off its own base. A coastal missile battery
 * covers the defender's base from the highest ground near it, where its radar
 * sees furthest out to sea, and its minelayer sails from the base at H-hour
 * to lay a field across the attacker's approach (`MINEFIELD_AT` of the way
 * from the defender's ships to the attacker's), then comes back to the water
 * off the base. The
 * attacker's mine countermeasures group waits alongside its own base for the
 * player to send it. Its amphibious group, two landing ships with a marine
 * company and a tank platoon aboard, sets out with the frigates at H-hour
 * and lands them on the coast nearest the middle of the theater, between the
 * defender's infantry and armour; they then move on to that point.
 *
 * The computer plays the defender (a basic defence: it holds its positions,
 * engages attackers that come near, falls back when broken and keeps its
 * units supplied); the player can take it over at any time.
 *
 * Units fire at whatever enemy their side sees in range. With a baked grid,
 * every land unit and destination is moved onto the nearest land, and ships
 * onto open water. Real forces come with the full editor (milestone 4).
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
    {
      id: "a-helos",
      side: "attacker",
      name: "Attacker assault helicopters",
      template: "generic-transport-helicopter-flight",
      position: base(-0.3),
      aboard: [{ id: "a-air-assault", name: "Attacker air assault infantry", template: "generic-air-assault-company" }],
    },
    { id: "a-gunships", side: "attacker", name: "Attacker attack helicopters", template: "generic-attack-helicopter-flight", position: base(-0.3) },
    { id: "d-fighters", side: "defender", name: "Defender fighters", template: "generic-fighter-flight", position: base(1.3), patrol: point(0.8, 0.5) },
    ...navalUnits(ctx.grid, at(0, 0.5), at(1, 0.5), point(0.5, 0.5)),
  ];

  const world = createWorld({
    seed,
    units: units.map((u) => {
      const { flight, ...profile } = templateUnit(u.template);
      const embarked = (u.aboard ?? []).map((a) => {
        const { flight: _none, ...land } = templateUnit(a.template);
        return { id: a.id, side: u.side, name: a.name, position: u.position, ...land };
      });
      return { id: u.id, side: u.side, name: u.name, position: u.position, ...profile, flight: flight ? { ...flight, base: u.position } : null, embarked };
    }),
  });
  applyCommand(world, ctx, { kind: "setAi", side: "defender", enabled: true });
  for (const u of units) {
    if (u.to && !u.layMinesAt) applyCommand(world, ctx, { kind: "setOrders", unit: u.id, orders: [{ kind: "move", to: u.to }] });
    if (u.patrol) applyCommand(world, ctx, { kind: "setOrders", unit: u.id, orders: [{ kind: "patrol", to: u.patrol }] });
    if (u.layMinesAt) {
      const lay = { kind: "layMines", to: u.layMinesAt } as const;
      applyCommand(world, ctx, { kind: "setOrders", unit: u.id, orders: u.to ? [lay, { kind: "move", to: u.to }] : [lay] });
    }
    if (u.landAt) applyCommand(world, ctx, { kind: "setOrders", unit: u.id, orders: [{ kind: "land", to: u.landAt }] });
  }
  return world;
}

/** Smallest sea the demo puts ships on, km². */
export const MIN_SEA_KM2 = 50;
/** The two sides' ships start at least this far apart, metres. */
const MIN_SEA_SEPARATION_M = 20_000;
/** How far along from the attacker's ships toward the defender's its amphibious group starts. */
const AMPHIBIOUS_AT = 0.05;
/** How far along from the defender's ships toward the attacker's the defender lays its minefield: near enough to be laid before the attacker comes in sight. */
const MINEFIELD_AT = 0.12;
/** The defender's coastal missile battery stands on the highest ground within this distance of its naval base, metres. */
const COASTAL_BATTERY_RADIUS_M = 5000;

/**
 * The demo's ships and naval bases, on the largest sea in the grid: each
 * side's base on the coast nearest its side's point, its ships on the open
 * water nearest the base; the attacker's landing force is sent to land its
 * troops by `objective`. None without a grid, without a large enough sea, or
 * when the two sides' ships would start too close together.
 */
function navalUnits(grid: TheaterGrid | null, attackerSide: GeoPoint, defenderSide: GeoPoint, objective: GeoPoint): DemoUnit[] {
  const sea = grid ? largestSea(grid) : null;
  if (!grid || !sea) return [];
  const aBase = nearestCoast(grid, sea, attackerSide);
  const dBase = nearestCoast(grid, sea, defenderSide);
  if (!aBase || !dBase) return [];
  const a = nearestOpenWater(grid, sea, aBase);
  const d = nearestOpenWater(grid, sea, dBase);
  if (distanceM(a, d) < MIN_SEA_SEPARATION_M) return [];
  return [
    { id: "a-ships", side: "attacker", name: "Attacker surface group", template: "generic-surface-group", position: a, to: d },
    {
      id: "a-fac",
      side: "attacker",
      name: "Attacker fast attack craft",
      template: "generic-fac-squadron",
      position: nearestOpenWater(grid, sea, interpolateGreatCircle(a, d, 0.1)),
      to: d,
    },
    {
      id: "a-mcm",
      side: "attacker",
      name: "Attacker mine countermeasures",
      template: "generic-mcm-group",
      // Alongside the base: a ship on a quay can put to sea.
      position: aBase,
    },
    { id: "a-naval-base", side: "attacker", name: "Attacker naval base", template: "generic-naval-base", position: aBase },
    {
      id: "a-amphib",
      side: "attacker",
      name: "Attacker amphibious group",
      template: "generic-amphibious-group",
      // Beside the frigates, a little toward the enemy.
      position: nearestOpenWater(grid, sea, interpolateGreatCircle(a, d, AMPHIBIOUS_AT)),
      aboard: [
        { id: "a-marines", name: "Attacker marines", template: "generic-mech-infantry-company" },
        { id: "a-marine-tanks", name: "Attacker marine tanks", template: "generic-tank-platoon" },
      ],
      landAt: objective,
    },
    { id: "d-frigate", side: "defender", name: "Defender frigate", template: "generic-frigate", position: d },
    { id: "d-naval-base", side: "defender", name: "Defender naval base", template: "generic-naval-base", position: dBase },
    {
      id: "d-minelayer",
      side: "defender",
      name: "Defender minelayer",
      template: "generic-minelayer",
      // Alongside the base, where it loaded its mines.
      position: dBase,
      layMinesAt: nearestOpenWater(grid, sea, interpolateGreatCircle(d, a, MINEFIELD_AT)),
      to: d,
    },
    {
      id: "d-coastal",
      side: "defender",
      name: "Defender coastal missiles",
      template: "generic-coastal-missile-battery",
      position: highGround(grid, dBase, COASTAL_BATTERY_RADIUS_M) ?? dBase,
    },
  ];
}

/**
 * Centre of the highest land cell within `radiusM` of `p`, other than the
 * cell `p` is in; ties go to the one nearest `p`, then to the first from the
 * north-west. Null if there is none.
 */
export function highGround(grid: TheaterGrid, p: GeoPoint, radiusM: number): GeoPoint | null {
  const own = cellIndexAt(grid, p);
  let best: { i: number; elevation: number; d: number } | null = null;
  for (let i = 0; i < grid.terrain.length; i++) {
    if (i === own || grid.terrain[i] === TerrainClass.Water) continue;
    const col = i % grid.cols;
    const c = cellCenter(grid, col, (i - col) / grid.cols);
    const d = distanceM(p, c);
    if (d > radiusM) continue;
    const elevation = grid.elevation[i]!;
    if (!best || elevation > best.elevation || (elevation === best.elevation && d < best.d)) best = { i, elevation, d };
  }
  if (!best) return null;
  const col = best.i % grid.cols;
  const c = cellCenter(grid, col, (best.i - col) / grid.cols);
  return { lon: c.lon, lat: c.lat };
}

/**
 * The cells of the largest body of water in the grid, as a mask (1 = in it),
 * or null if it is smaller than `MIN_SEA_KM2`. Cells count as joined only
 * side by side, as ships cannot slip between two land cells that touch at a
 * corner. Ties go to the body found first, scanning from the north-west.
 */
export function largestSea(grid: TheaterGrid): Uint8Array | null {
  const { cols, rows, terrain } = grid;
  const label = new Int32Array(cols * rows).fill(-1);
  let best = -1;
  let bestSize = 0;
  const queue: number[] = [];
  for (let start = 0; start < cols * rows; start++) {
    if (terrain[start] !== TerrainClass.Water || label[start] !== -1) continue;
    label[start] = start;
    queue.length = 0;
    queue.push(start);
    for (let k = 0; k < queue.length; k++) {
      const i = queue[k]!;
      const col = i % cols;
      const row = (i - col) / cols;
      for (const [dc, dr] of [[0, -1], [1, 0], [0, 1], [-1, 0]] as const) {
        const c = col + dc;
        const r = row + dr;
        if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
        const j = r * cols + c;
        if (terrain[j] !== TerrainClass.Water || label[j] !== -1) continue;
        label[j] = start;
        queue.push(j);
      }
    }
    if (queue.length > bestSize) {
      best = start;
      bestSize = queue.length;
    }
  }
  if (best < 0 || (bestSize * grid.cellSizeM * grid.cellSizeM) / 1e6 < MIN_SEA_KM2) return null;
  const mask = new Uint8Array(cols * rows);
  for (let i = 0; i < mask.length; i++) if (label[i] === best) mask[i] = 1;
  return mask;
}

/**
 * Centre of the cell of `sea` nearest to `p` that is open water (its eight
 * neighbours are in the sea too), or of the nearest cell of it if none is.
 */
export function nearestOpenWater(grid: TheaterGrid, sea: Uint8Array, p: GeoPoint): GeoPoint {
  const inSea = (c: number, r: number) => c >= 0 && r >= 0 && c < grid.cols && r < grid.rows && sea[r * grid.cols + c] === 1;
  const open = (col: number, row: number) => {
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (!inSea(col + dc, row + dr)) return false;
    return true;
  };
  return (nearestCell(grid, p, open) ?? nearestCell(grid, p, inSea))!;
}

/** Centre of the land cell nearest to `p` with a side on `sea`, or null if the sea has no coast in the grid. */
export function nearestCoast(grid: TheaterGrid, sea: Uint8Array, p: GeoPoint): GeoPoint | null {
  const { cols, rows } = grid;
  const inSea = (c: number, r: number) => c >= 0 && r >= 0 && c < cols && r < rows && sea[r * cols + c] === 1;
  return nearestCell(grid, p, (col, row) => {
    if (grid.terrain[row * cols + col] === TerrainClass.Water) return false;
    return inSea(col, row - 1) || inSea(col + 1, row) || inSea(col, row + 1) || inSea(col - 1, row);
  });
}

/** Centre of the cell nearest to `p` (in cells) that passes `test`, or null if none does; ties go to the first from the north-west. */
function nearestCell(grid: TheaterGrid, p: GeoPoint, test: (col: number, row: number) => boolean): GeoPoint | null {
  const { cols, rows, bbox } = grid;
  const x = ((p.lon - bbox.west) / (bbox.east - bbox.west)) * cols;
  const y = ((bbox.north - p.lat) / (bbox.north - bbox.south)) * rows;
  let best: { col: number; row: number; d2: number } | null = null;
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const d2 = (col + 0.5 - x) ** 2 + (row + 0.5 - y) ** 2;
      if (best && d2 >= best.d2) continue;
      if (test(col, row)) best = { col, row, d2 };
    }
  }
  if (!best) return null;
  const c = cellCenter(grid, best.col, best.row);
  return { lon: c.lon, lat: c.lat };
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

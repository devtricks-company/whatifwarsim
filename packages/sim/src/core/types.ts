import type { TheaterGrid } from "@whatifsim/geo/grid";
import type { RngState } from "./rng";

export type SideId = "attacker" | "defender";

export interface GeoPoint {
  lon: number;
  lat: number;
}

export interface SimEvent {
  tick: number;
  /** Simulated seconds since H-hour when the event happened. */
  time: number;
  type: string;
  payload?: Record<string, unknown>;
}

/** How a land unit moves: decides its speed on each kind of ground. */
export type MobilityClass = "tracked" | "wheeled" | "foot";
export const MOBILITY_CLASSES: readonly MobilityClass[] = ["tracked", "wheeled", "foot"];

/** Land-cover classes of the baked grid that have their own off-road speed. */
export type TerrainKey = "open" | "rough" | "forest" | "urban" | "wetland";
export const TERRAIN_KEYS: readonly TerrainKey[] = ["open", "rough", "forest", "urban", "wetland"];

/** March rates of one mobility class. Plain numbers: their sources and confidence live in the data package. */
export interface MobilityProfile {
  /** Unit march rate on a usable road, km/h. */
  roadKph: number;
  /** Unit march rate off road for each land-cover class, km/h. 0 = impassable. */
  terrainKph: Record<TerrainKey, number>;
  /** Slope (rise over run, e.g. 0.3 = 30 %) at which off-road speed falls to zero. */
  maxSlope: number;
}

export type MovementTable = Record<MobilityClass, MobilityProfile>;

/**
 * Static inputs handed to every system beside the world. Not part of
 * `WorldState`, so it is never cloned, posted every tick or hashed.
 * A run is reproducible only with the same context.
 */
export interface SimContext {
  /** Baked terrain of the theater, or null to move in straight lines over open ground. */
  grid: TheaterGrid | null;
  /** March rates by mobility class and ground. */
  movement: MovementTable;
}

/** Go to a point, following the fastest route over the terrain. */
export interface MoveOrder {
  kind: "move";
  /** Unique within the world (`o1`, `o2`, …). */
  id: string;
  /** Where the unit was sent. */
  to: GeoPoint;
  /**
   * Planned route. `path[0]` is where the order starts; the last point is `to`,
   * or the closest reachable point when `blocked`. Planned when the order is
   * given, so it can be shown before the unit sets off.
   */
  path: GeoPoint[];
  /** True when `to` cannot be reached; the route ends at the closest point the unit can reach. */
  blocked: boolean;
  /** Index in `path` of the next point to reach. 0 until the order starts. */
  next: number;
}

export type Order = MoveOrder;

/**
 * Minimal land unit. The full aggregate model (platform counts, cohesion,
 * suppression, ammo, fuel, posture) arrives with combat and supply.
 */
export interface UnitState {
  id: string;
  side: SideId;
  name: string;
  position: GeoPoint;
  mobility: MobilityClass;
  /** Top speed of the unit's slowest vehicle (or soldiers), km/h. Caps every march rate. */
  maxSpeedKph: number;
  /** Order queue: the first order is being carried out; the rest follow in turn. Empty = holding. */
  orders: Order[];
}

/** A unit as given to `createWorld`: orders are added afterwards with commands. */
export type UnitSpec = Omit<UnitState, "orders">;

/** Complete simulation state. Must stay JSON-serialisable. */
export interface WorldState {
  seed: number;
  tick: number;
  /** Simulated seconds since H-hour at the start of the current tick. */
  time: number;
  /** Simulated seconds advanced by each step. */
  tickSeconds: number;
  rng: RngState;
  units: UnitState[];
  events: SimEvent[];
  /** Number of the next order id to hand out. */
  nextOrderId: number;
}

/** A system reads and mutates the world for one tick. Must be deterministic. */
export type System = (world: WorldState, ctx: SimContext) => void;

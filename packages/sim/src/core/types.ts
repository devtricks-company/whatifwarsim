import type { TheaterGrid } from "@whatifsim/geo/grid";
import type { RngState } from "./rng";

export type SideId = "attacker" | "defender";
export const SIDES: readonly SideId[] = ["attacker", "defender"];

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

/** What a unit counts as when something tries to detect or shoot it (same list as the data package). */
export type TargetClass =
  | "infantry"
  | "soft-vehicle"
  | "light-armor"
  | "heavy-armor"
  | "structure"
  | "fortification"
  | "fixed-wing"
  | "rotary-wing"
  | "uav"
  | "missile"
  | "small-boat"
  | "surface-ship"
  | "submarine";
export const TARGET_CLASSES: readonly TargetClass[] = [
  "infantry",
  "soft-vehicle",
  "light-armor",
  "heavy-armor",
  "structure",
  "fortification",
  "fixed-wing",
  "rotary-wing",
  "uav",
  "missile",
  "small-boat",
  "surface-ship",
  "submarine",
];

/** How easy a unit is to detect (same list as the data package). */
export type Signature = "very-low" | "low" | "medium" | "high" | "very-high";
export const SIGNATURES: readonly Signature[] = ["very-low", "low", "medium", "high", "very-high"];

/** One of a unit's sensors, as plain numbers (sources and confidence stay in the data package). */
export interface SensorSpec {
  name: string;
  /** Range against a high-signature target in the open, metres. */
  rangeM: number;
  /** Target classes it can detect. */
  detects: TargetClass[];
  /** Needs a clear line of sight (eyes, optics, radar). */
  lineOfSight: boolean;
}

/** The assumptions behind fog of war, as plain numbers (from the data package's DetectionModel). */
export interface DetectionModel {
  /** How often every unit looks around, seconds. */
  scanSeconds: number;
  /** How long a side keeps an enemy's last known position after losing sight of it, seconds. */
  memorySeconds: number;
  /** Range factor by target signature. */
  signatureFactor: Record<Signature, number>;
  /** Range factor for a target standing in each kind of ground. */
  concealment: Record<TerrainKey, number>;
  /** Height of the cover in each kind of ground, metres; blocks sight lines that pass through it. */
  clutterHeightM: Record<TerrainKey, number>;
  /** Observer eye or sensor height above the ground, metres. */
  observerHeightM: number;
  /** Height of a target that has to be visible, metres. */
  targetHeightM: number;
}

/** What a side knows about one enemy unit. */
export interface Contact {
  /** The enemy unit's id. */
  unit: string;
  /** Where it was when last seen. */
  position: GeoPoint;
  /** Simulated seconds when the side first saw it, and when it last saw it. */
  firstSeen: number;
  lastSeen: number;
  /** Seen at the latest scan. False: only its last known position is known. */
  inSight: boolean;
}

/**
 * Static inputs handed to every system beside the world. Not part of
 * `WorldState`, so it is never cloned, posted every tick or hashed.
 * A run is reproducible only with the same context.
 */
export interface SimContext {
  /** Baked terrain of the theater, or null to move in straight lines over open ground (and see over flat ground). */
  grid: TheaterGrid | null;
  /** March rates by mobility class and ground. */
  movement: MovementTable;
  /** How units spot each other. */
  detection: DetectionModel;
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
  /** What it counts as for enemy sensors (and, later, weapons). */
  targetClass: TargetClass;
  signature: Signature;
  sensors: SensorSpec[];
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
  /** Each side's picture of the enemy (fog of war), in the order the units were first seen. */
  contacts: Record<SideId, Contact[]>;
}

/** A system reads and mutates the world for one tick. Must be deterministic. */
export type System = (world: WorldState, ctx: SimContext) => void;

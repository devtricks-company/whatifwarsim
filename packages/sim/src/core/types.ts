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

/** One weapon type, as plain numbers (from the data package's Weapon record). */
export interface WeaponSpec {
  name: string;
  minRangeM: number;
  maxRangeM: number;
  /** Shots (or rounds, bursts, salvos) per minute per weapon in combat. */
  ratePerMin: number;
  /** Kill chance per shot against one platform of each target class it can engage. */
  pk: Partial<Record<TargetClass, number>>;
  /** Fires over hills at targets other units see (artillery, mortars), instead of at targets in its own line of sight. */
  indirect: boolean;
}

/** Weapon types by id. */
export type WeaponTable = Record<string, WeaponSpec>;

/** The assumptions behind ground combat, as plain numbers (from the data package's CombatModel). */
export interface CombatModel {
  /** How often units fire, seconds. */
  intervalSeconds: number;
  /** Share of a direct-fire weapon's rate of fire that becomes aimed shots in a sustained fight. */
  directFireShare: number;
  /** The same for indirect fire. */
  indirectFireShare: number;
  /** Kill chance at a weapon's maximum range as a fraction of its pk; falls linearly from the full pk at zero range. */
  pkAtMaxRange: number;
  /** Kill-chance factor for a target in each kind of ground. */
  cover: Record<TerrainKey, number>;
  /** Kill-chance factor when the firing unit is on the move. */
  movingFireFactor: number;
  /** Suppression added per shot received, divided by the platforms still fighting. */
  suppressionPerShot: number;
  /** Time for suppression to halve once fire stops, seconds. */
  suppressionHalfLifeSeconds: number;
  /** Rate-of-fire factor at full suppression. */
  suppressedFireFactor: number;
  /** Strength below which a unit stops attacking. */
  breakpoint: number;
  /** An attacking unit closes to this share of its weapon range against the target. */
  standoff: number;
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
  /** Weapon types the units carry, by id. */
  weapons: WeaponTable;
  /** How ground fire is resolved. */
  combat: CombatModel;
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

/**
 * Close on an enemy unit and fight it: follow a route toward where the side
 * last saw it until within `standoff` × weapon range, then halt and fire.
 * Ends when the target is destroyed or the side loses track of it.
 */
export interface AttackOrder {
  kind: "attack";
  id: string;
  /** The enemy unit's id. */
  target: string;
  /** Where the route leads: the target's known position when the route was last planned. */
  to: GeoPoint;
  path: GeoPoint[];
  blocked: boolean;
  next: number;
  /** In range of the target: halted and firing. */
  engaged: boolean;
}

export type Order = MoveOrder | AttackOrder;

/** One kind of weapon on a platform. */
export interface WeaponMount {
  /** Id in `SimContext.weapons`. */
  weapon: string;
  /** How many each platform carries. */
  count: number;
}

/** The platforms of one type in a unit (e.g. its 14 tanks). */
export interface ElementState {
  /** Platform id in the data package. */
  platform: string;
  name: string;
  targetClass: TargetClass;
  /** Platforms still fighting. */
  count: number;
  /** Platforms at the start. */
  initial: number;
  weapons: WeaponMount[];
}

/** A target a unit is engaging: one of its weapons had it in reach in the latest combat round (whether or not a shot came off). */
export interface FireRecord {
  target: string;
  indirect: boolean;
}

/**
 * A land unit: an aggregate of platforms. Ammunition, fuel and posture arrive
 * with supply and the AI.
 */
export interface UnitState {
  id: string;
  side: SideId;
  name: string;
  position: GeoPoint;
  mobility: MobilityClass;
  /** Top speed of the unit's slowest vehicle (or soldiers), km/h. Caps every march rate. */
  maxSpeedKph: number;
  /** What it counts as for enemy sensors: its most visible platforms. */
  targetClass: TargetClass;
  signature: Signature;
  sensors: SensorSpec[];
  /** Its platforms, by type. Empty for a unit that does not fight (it cannot be hit either). */
  elements: ElementState[];
  /** 0–1: how much incoming fire is holding it down; slows its own fire. */
  suppression: number;
  /** Below the breakpoint: it halted, and no longer attacks or fires (it can still be ordered to move). */
  broken: boolean;
  /** Targets it is engaging (see FireRecord). */
  firing: FireRecord[];
  /** Order queue: the first order is being carried out; the rest follow in turn. Empty = holding. */
  orders: Order[];
}

/** A unit as given to `createWorld`: orders are added afterwards with commands, and it starts unsuppressed. */
export type UnitSpec = Omit<UnitState, "orders" | "suppression" | "broken" | "firing">;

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

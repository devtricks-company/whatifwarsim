import type { TheaterGrid } from "@whatifsim/geo";
import type {
  Command,
  Contact,
  FireRecord,
  FlightState,
  GeoPoint,
  MinefieldState,
  Mobility,
  ObjectiveState,
  SideId,
  Signature,
  SimContext,
  SimEvent,
  TargetClass,
  VictoryState,
  WorldState,
} from "@whatifsim/sim";
import type { RunRecord } from "../report/record";

/** Speed multipliers offered in the UI (simulated seconds per wall-clock second). */
export const SPEEDS = [1, 10, 60, 300, 900, 3600] as const;
export const DEFAULT_SPEED = 60;
export const MAX_SPEED = 3600;

/** Static rules the engine needs besides the world and the baked grid (march rates, detection, weapons, combat, flights, ships, supply, AI). */
export type SimRules = Omit<SimContext, "grid">;

/** Messages from the UI to the simulation worker. */
export type UiToSim =
  /** `theater` (the baked grid) and `rules` are static inputs kept beside the world, not inside it. */
  | { type: "init"; runId: number; world: WorldState; speed: number; theater: TheaterGrid | null; rules: SimRules }
  | { type: "play" }
  | { type: "pause" }
  | { type: "setSpeed"; speed: number }
  | { type: "stepOnce" }
  /** Applied before the next tick, whether the run is playing or paused. */
  | { type: "command"; command: Command }
  /** Send the run's record so far (for the after-action report). */
  | { type: "report" };

/** What the UI needs to show one order. Its route arrives separately (`SimSnapshot.paths`). */
export interface OrderView {
  id: string;
  /**
   * move and attack for land units and ships, embark for land units, layMines and land for ships; attack and patrol
   * for flights, and pickup and land for transport helicopters.
   */
  kind: "move" | "attack" | "patrol" | "layMines" | "land" | "embark" | "pickup";
  /** Attack orders: the enemy unit's id; null for other orders. */
  target: string | null;
  /** Attack orders: in range of the target, halted and firing. */
  engaged: boolean;
  /** Patrol orders: holding over the station. */
  onStation: boolean;
  /** Lay-mines orders: arrived, and laying. */
  laying: boolean;
  /** Land orders: arrived, and putting troops ashore (helicopters: setting them down). */
  landing: boolean;
  /** Embark orders: the landing ship's id; null for other orders. */
  ship: string | null;
  /** Pickup orders: the land unit's id; null for other orders. */
  troops: string | null;
  /** Embark orders: going aboard; pickup orders: taking the troops aboard. */
  boarding: boolean;
  /** Where the unit was sent (attack orders: where the target was last seen; patrols: the station). */
  to: GeoPoint;
  /** The destination cannot be reached; the route ends at the closest reachable point. */
  blocked: boolean;
  /** Index in the route of the next point to reach; 0 until the order starts. */
  next: number;
}

/** What the UI needs to draw one unit. */
export interface UnitView {
  id: string;
  side: SideId;
  name: string;
  /** How it moves: over the ground by its mobility class, or by sea; null for aircraft and fixed installations. */
  mobility: Mobility | null;
  /** Top speed; for a ship, the speed it sails at. */
  maxSpeedKph: number;
  /** Ships: mast height above the waterline, metres (decides its horizon); null for anything else. */
  heightM: number | null;
  /** Aircraft only: its base, fuel and where it is in its sortie. Null for land units. */
  flight: FlightState | null;
  /** Weapons with a counted load: shots left, and a full load for the platforms left. */
  stores: { weapon: string; name: string; rounds: number; full: number }[];
  /** Land vehicles: share of full tanks left (0–1), and how far full tanks take it, km. Null when it burns no fuel moving. */
  fuel: number | null;
  fuelRangeKm: number | null;
  /** Supply units and depots: supplies left, and what the platforms left can carry, tonnes. Null for units that carry none. */
  cargo: { tonnes: number; capacity: number } | null;
  /** The supply source it drew on in the latest handover (possibly itself), or null. */
  resupplying: string | null;
  /** What it counts as for enemy sensors. */
  targetClass: TargetClass;
  signature: Signature;
  /** Mine countermeasures vessels: mines it clears per hour, all its platforms together; 0 for anything else. */
  sweepPerHour: number;
  /** Land units: weight, tonnes (what a landing ship has to lift); null if not known, and for anything else. */
  weightT: number | null;
  /**
   * Landing ships and transport helicopters: tonnes of land units they carry, tonnes aboard, tonnes they land or take
   * aboard per hour, and the most one of them lifts (no heavier vehicle fits); null for anything else.
   */
  lift: { capacityT: number; usedT: number; ratePerHour: number; craftT: number } | null;
  /** Landing ships and transport helicopters: the land units aboard, in the order they will land (at the carrier's position). */
  embarked: UnitView[];
  /** Not ready yet: when it will be (simulated seconds since H-hour); until then it holds where it is (a flight on the ground). Null once ready. */
  readyAt: number | null;
  /** Its sensors, with their range against a large target in the open, metres. */
  sensors: { name: string; rangeM: number }[];
  /** Its platforms by type: still fighting, and at the start. */
  elements: { platform: string; name: string; count: number; initial: number }[];
  /** Share of its platforms still fighting, 0–1. */
  strength: number;
  /** 0–1: how much incoming fire is holding it down. */
  suppression: number;
  /** No longer combat effective: it does not attack or fire. */
  broken: boolean;
  /** Targets it is engaging: in reach of one of its weapons in the latest combat round. */
  firing: FireRecord[];
  /** Position after the latest tick. */
  position: GeoPoint;
  /** Position before the latest tick; the globe interpolates between the two. */
  prevPosition: GeoPoint;
  /** Order queue; the first is being carried out. Empty = holding. */
  orders: OrderView[];
}

/** What the UI needs to draw one salvo of missiles in flight. */
export interface MissileView {
  id: string;
  /** The side that fired it. */
  side: SideId;
  /** Weapon id in the rules' weapon table. */
  weapon: string;
  /** The unit that fired it, and the enemy unit it flies at. */
  shooter: string;
  target: string;
  /** Missiles still flying. */
  count: number;
  /** The other side has it on a sensor. */
  spotted: boolean;
  /** Position after the latest tick. */
  position: GeoPoint;
  /** Position before the latest tick (where it was fired, for a salvo fired in the latest tick); the globe interpolates between the two. */
  prevPosition: GeoPoint;
}

/** What the UI needs to draw one minefield (the engine's own record: it is small and plain). */
export type MinefieldView = Omit<MinefieldState, "swept">;

/** A unit still to arrive in the theater. */
export interface ReinforcementView {
  id: string;
  side: SideId;
  name: string;
  /** Simulated seconds since H-hour. */
  arrivesAt: number;
  /** An aircraft unit: it arrives at its airbase. */
  flight: boolean;
  /** Units aboard it. */
  aboard: number;
}

/** A phase of a side's plan: whether it has started, and ended. */
export interface PhaseView {
  id: string;
  side: SideId;
  name: string;
  /** Simulated seconds since H-hour; null until it has. */
  startedAt: number | null;
  endedAt: number | null;
  /** When it is set to start, once known: its set time, or when its start condition was met plus its delay. */
  startsAt: number | null;
}

export interface SimSnapshot {
  runId: number;
  tick: number;
  /** Simulated seconds since H-hour. */
  time: number;
  tickSeconds: number;
  /** How far (0–1) the run had progressed from `prevPosition` toward `position` when the snapshot was taken. */
  alpha: number;
  running: boolean;
  speed: number;
  units: UnitView[];
  /** Salvos of missiles in flight. */
  missiles: MissileView[];
  /** Minefields, in the order they were laid. */
  minefields: MinefieldView[];
  /** Units still to arrive, earliest first. */
  reinforcements: ReinforcementView[];
  /** The areas the attacker has to take, and who holds each. */
  objectives: ObjectiveState[];
  /** How the run is decided, and whether it has been; null: it never is. */
  victory: VictoryState | null;
  /** Both sides' phases and how far each has got (a side's view shows only its own). */
  phases: PhaseView[];
  /** Events emitted since the previous snapshot. */
  newEvents: SimEvent[];
  /**
   * Routes of orders that are new or replanned since the previous snapshot, by
   * order id. Routes change rarely, so they are not repeated in every snapshot.
   */
  paths: Record<string, GeoPoint[]>;
  /** Each side's picture of the enemy (fog of war), as of the latest scan. */
  contacts: Record<SideId, Contact[]>;
  /** Which sides the computer plays. */
  ai: Record<SideId, string | null>;
}

/** Messages from the simulation worker to the UI. */
export type SimToUi =
  | { type: "snapshot"; snapshot: SimSnapshot }
  /** The run's record as of `record.time`. */
  | { type: "report"; runId: number; record: RunRecord }
  | { type: "error"; message: string };

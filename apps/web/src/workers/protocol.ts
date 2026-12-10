import type { TheaterGrid } from "@whatifsim/geo";
import type { Command, GeoPoint, MobilityClass, MovementTable, SideId, SimEvent, WorldState } from "@whatifsim/sim";

/** Speed multipliers offered in the UI (simulated seconds per wall-clock second). */
export const SPEEDS = [1, 10, 60, 300, 900, 3600] as const;
export const DEFAULT_SPEED = 60;
export const MAX_SPEED = 3600;

/** Messages from the UI to the simulation worker. */
export type UiToSim =
  /** `theater` (the baked grid) and `movement` are static inputs kept beside the world, not inside it. */
  | { type: "init"; runId: number; world: WorldState; speed: number; theater: TheaterGrid | null; movement: MovementTable }
  | { type: "play" }
  | { type: "pause" }
  | { type: "setSpeed"; speed: number }
  | { type: "stepOnce" }
  /** Applied before the next tick, whether the run is playing or paused. */
  | { type: "command"; command: Command };

/** What the UI needs to show one order. Its route arrives separately (`SimSnapshot.paths`). */
export interface OrderView {
  id: string;
  /** Where the unit was sent. */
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
  mobility: MobilityClass;
  maxSpeedKph: number;
  /** Position after the latest tick. */
  position: GeoPoint;
  /** Position before the latest tick; the globe interpolates between the two. */
  prevPosition: GeoPoint;
  /** Order queue; the first is being carried out. Empty = holding. */
  orders: OrderView[];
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
  /** Events emitted since the previous snapshot. */
  newEvents: SimEvent[];
  /**
   * Routes of orders that are new or replanned since the previous snapshot, by
   * order id. Routes change rarely, so they are not repeated in every snapshot.
   */
  paths: Record<string, GeoPoint[]>;
}

/** Messages from the simulation worker to the UI. */
export type SimToUi = { type: "snapshot"; snapshot: SimSnapshot } | { type: "error"; message: string };

import type { TheaterGrid } from "@whatifsim/geo";
import type { GeoPoint, SideId, SimEvent, WorldState } from "@whatifsim/sim";

/** Speed multipliers offered in the UI (simulated seconds per wall-clock second). */
export const SPEEDS = [1, 10, 60, 300, 900, 3600] as const;
export const DEFAULT_SPEED = 60;
export const MAX_SPEED = 3600;

/** Messages from the UI to the simulation worker. */
export type UiToSim =
  /** `theater` is the baked terrain grid: static data kept beside the world, not inside it. */
  | { type: "init"; runId: number; world: WorldState; speed: number; theater: TheaterGrid | null }
  | { type: "play" }
  | { type: "pause" }
  | { type: "setSpeed"; speed: number }
  | { type: "stepOnce" };

/** What the UI needs to draw one unit. */
export interface UnitView {
  id: string;
  side: SideId;
  name: string;
  /** Position after the latest tick. */
  position: GeoPoint;
  /** Position before the latest tick; the globe interpolates between the two. */
  prevPosition: GeoPoint;
  /** Where the unit is heading, if anywhere. */
  destination?: GeoPoint;
  moving: boolean;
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
}

/** Messages from the simulation worker to the UI. */
export type SimToUi = { type: "snapshot"; snapshot: SimSnapshot } | { type: "error"; message: string };

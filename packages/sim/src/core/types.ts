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

/**
 * Minimal unit shape for the engine skeleton. The full aggregate model
 * (platform counts, cohesion, suppression, ammo, fuel, posture, orders)
 * arrives in milestone 2.
 */
export interface UnitState {
  id: string;
  side: SideId;
  name: string;
  position: GeoPoint;
  /** Where the unit is heading; cleared on arrival. Milestone 2 replaces this with orders. */
  destination?: GeoPoint;
  /** Movement speed, km/h. */
  speedKph?: number;
}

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
}

/** A system reads and mutates the world for one tick. Must be deterministic. */
export type System = (world: WorldState) => void;

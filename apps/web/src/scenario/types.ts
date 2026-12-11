import type { BBox } from "@whatifsim/geo";
import type { GeoPoint, OrderSpec, SideId } from "@whatifsim/sim";

/** Version of the scenario format: raised whenever a scenario saved earlier would no longer load as it is. */
export const SCENARIO_FORMAT = 1;

/** Who gives a side's orders. */
export type Controller = "player" | "computer";

/** One side of the conflict. */
export interface SideSetup {
  /** ISO 3166-1 alpha-3 code of the country fighting on this side (see `COUNTRIES`), or null for a side with no country. */
  country: string | null;
  /** Who gives its orders from H-hour. Either side can be handed over or taken back during a run. */
  controller: Controller;
}

/** A land unit that starts aboard a landing ship or transport helicopters. */
export interface EmbarkedUnit {
  id: string;
  name: string;
  /** Unit template in packages/data. */
  template: string;
}

/** One unit of a side's forces, as it stands at H-hour. */
export interface ScenarioUnit {
  /** Unique within the scenario, units aboard included. */
  id: string;
  side: SideId;
  name: string;
  /** Unit template in packages/data: its platforms decide how it moves, fights, is seen and sees. */
  template: string;
  /** Where a land unit or ship starts; a flight's base. */
  position: GeoPoint;
  /** Orders it carries out from H-hour, one after the other. Empty: it waits for orders. */
  orders: OrderSpec[];
  /** Landing ships and transport helicopters: the land units aboard at H-hour, in the order they go ashore. */
  aboard: EmbarkedUnit[];
}

/**
 * Everything that sets up an operation, as plain data (it survives JSON as it
 * is). The same scenario and the same baked terrain always give the same run.
 * The baked grid is kept beside it, not in it: it is large, and it is baked
 * from the theater.
 */
export interface Scenario {
  format: typeof SCENARIO_FORMAT;
  /** The area where the operation happens; null until one is drawn (the forces then stand in a default area). */
  targetArea: BBox | null;
  /** Margin around the target area that makes up the theater, km. */
  marginKm: number;
  sides: Record<SideId, SideSetup>;
  /** Both sides' forces at H-hour. */
  units: ScenarioUnit[];
  /** Where each side may place its units (a flight: its base) before H-hour. */
  zones: Record<SideId, BBox>;
  /** Seed of the run's random numbers. */
  seed: number;
}

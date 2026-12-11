import type { BBox } from "@whatifsim/geo";
import type { GeoPoint, OrderSpec, PhaseStart, PhaseTask, SideId } from "@whatifsim/sim";
import type { Assumption } from "../assumptions/overrides";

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
  /** Id of the AI doctrine the computer plays it by (packages/data/ai), whenever it plays it. */
  doctrine: string;
}

/** A land unit that starts aboard a landing ship or transport helicopters. */
export interface EmbarkedUnit {
  id: string;
  name: string;
  /** Unit template in packages/data. */
  template: string;
}

/**
 * When a unit joins the fight, in seconds after H-hour:
 * - "hHour": in place and ready at H-hour;
 * - "ready": in place at H-hour but not ready until `at`: it holds where it
 *   is (a flight stays on the ground), though it can see, fire back and be hit;
 * - "arrives": not in the theater until `at`, when it arrives where it is
 *   placed (a flight at its airbase), with the units aboard it.
 */
export type Availability = { kind: "hHour" } | { kind: "ready" | "arrives"; at: number };

/** In place and ready at H-hour. */
export const AT_H_HOUR: Availability = Object.freeze({ kind: "hHour" });

/** An airfield of one side, where its flights are based: they take off, land, refuel and rearm there. */
export interface ScenarioAirbase {
  /** Unique among the scenario's airbases. */
  id: string;
  side: SideId;
  name: string;
  position: GeoPoint;
}

/** An area on the ground the attacker has to take: a circle, held by the defender at H-hour. */
export interface ScenarioObjective {
  /** Unique among the scenario's objectives. */
  id: string;
  name: string;
  position: GeoPoint;
  radiusKm: number;
}

/**
 * How a run is decided: the attacker wins by holding `needed` objectives
 * (or all of them) for `holdFor` seconds without a break; otherwise the
 * defender wins at `timeLimit` seconds after H-hour. Applies only when the
 * scenario has objectives.
 */
export interface VictoryConditions {
  needed: number | "all";
  holdFor: number;
  timeLimit: number;
}

export const DEFAULT_VICTORY: VictoryConditions = Object.freeze({ needed: "all", holdFor: 1800, timeLimit: 24 * 3600 });

/**
 * A phase of a side's plan: orders for some of its units, given together when
 * the phase starts (at a set time, or when another phase of the side starts or
 * ends, or when the attacker comes to hold an objective). The units' own
 * `orders` are their opening orders, before any phase.
 */
export interface ScenarioPhase {
  /** Unique among the scenario's phases. */
  id: string;
  side: SideId;
  name: string;
  start: PhaseStart;
  /** At most one per unit. */
  tasks: PhaseTask[];
}

/** One unit of a side's forces, as it stands at H-hour. */
export interface ScenarioUnit {
  /** Unique within the scenario, units aboard included. */
  id: string;
  side: SideId;
  name: string;
  /** Unit template in packages/data: its platforms decide how it moves, fights, is seen and sees. */
  template: string;
  /** Where a land unit or ship starts; a flight's base (its airbase's position). */
  position: GeoPoint;
  /** Flights: the id of the airbase it is based at; null for anything else. */
  airbase: string | null;
  /** When it joins the fight. */
  available: Availability;
  /** Orders it carries out once it is ready (or has arrived), one after the other. Empty: it waits for orders. */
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
  /** Both sides' forces: in place at H-hour, or arriving later. */
  units: ScenarioUnit[];
  /** Both sides' airbases. */
  airbases: ScenarioAirbase[];
  /** Both sides' plans after their opening orders, phase by phase; a phase follows only phases listed before it. */
  phases: ScenarioPhase[];
  /** What the attacker has to take; none: the run is never decided. */
  objectives: ScenarioObjective[];
  victory: VictoryConditions;
  /** Where each side may place its units and airbases. */
  zones: Record<SideId, BBox>;
  /** Seed of the run's random numbers. */
  seed: number;
  /** Numbers from the data this scenario runs with instead of the data's own (see src/assumptions). */
  assumptions: Assumption[];
}

import { createRng } from "./rng";
import { cargoCapacityT } from "../supply/levels";
import type { OrderSpec } from "../orders/commands";
import type { FlightState, MinefieldState, ObjectiveState, PhaseState, SimContext, System, UnitSpec, UnitState, VictoryRules, WorldState } from "./types";

export const DEFAULT_TICK_SECONDS = 5;

/** A minefield laid before H-hour, as given to `createWorld`: the enemy does not know of it. */
export type MinefieldSpec = Pick<MinefieldState, "side" | "weapon" | "position" | "radiusM" | "mines">;

/** A unit arriving after H-hour, as given to `createWorld` (see `Reinforcement`). */
export interface ReinforcementSpec {
  /** Simulated seconds since H-hour. */
  arrivesAt: number;
  unit: UnitSpec;
  orders?: OrderSpec[];
}

/** An objective as given to `createWorld`: held by the defender at H-hour unless `holder` says otherwise. */
export type ObjectiveSpec = Pick<ObjectiveState, "id" | "name" | "position" | "radiusM"> & Partial<Pick<ObjectiveState, "holder">>;

/** A phase as given to `createWorld`, before it has started. */
export type PhaseSpec = Pick<PhaseState, "id" | "side" | "name" | "start" | "tasks">;

export interface CreateWorldOptions {
  seed: number;
  tickSeconds?: number;
  units?: UnitSpec[];
  minefields?: MinefieldSpec[];
  reinforcements?: ReinforcementSpec[];
  objectives?: ObjectiveSpec[];
  /** How the run is decided; omitted or null: it never is. */
  victory?: VictoryRules | null;
  /** Both sides' plans after their opening orders. */
  phases?: PhaseSpec[];
}

export function createWorld({
  seed,
  tickSeconds = DEFAULT_TICK_SECONDS,
  units = [],
  minefields = [],
  reinforcements = [],
  objectives = [],
  victory = null,
  phases = [],
}: CreateWorldOptions): WorldState {
  return {
    seed,
    tick: 0,
    time: 0,
    tickSeconds,
    rng: createRng(seed),
    units: cloneData(units).map(startUnit),
    // Earliest first; a stable sort keeps the given order for the same time.
    reinforcements: cloneData(reinforcements)
      .map((r) => ({ arrivesAt: r.arrivesAt, unit: startUnit({ ...r.unit, readyAt: null }), orders: r.orders ?? [] }))
      .sort((a, b) => a.arrivesAt - b.arrivesAt),
    missiles: [],
    minefields: cloneData(minefields).map((f, i) => ({ id: `f${i + 1}`, ...f, laid: f.mines, discovered: false, swept: 0 })),
    objectives: cloneData(objectives).map((o) => ({ id: o.id, name: o.name, position: o.position, radiusM: o.radiusM, holder: o.holder ?? "defender", contested: false })),
    victory: victory ? { rules: { ...victory }, holdingSince: null, outcome: null } : null,
    phases: cloneData(phases).map((p) => ({ id: p.id, side: p.side, name: p.name, start: p.start, tasks: p.tasks, armedAt: null, startedAt: null, endedAt: null, pending: [] })),
    events: [],
    nextOrderId: 1,
    nextMissileId: 1,
    nextMinefieldId: minefields.length + 1,
    contacts: { attacker: [], defender: [] },
    ai: { attacker: null, defender: null },
  };
}

/** A unit as it starts: full loads, no orders; the units aboard a landing ship start where it is, ready to go once landed. */
function startUnit(u: UnitSpec): UnitState {
  for (const e of u.elements) for (const m of e.weapons) if (m.load !== undefined) m.rounds = m.load * m.count * e.count;
  const flight: FlightState | null = u.flight
    ? { ...u.flight, status: "ready", fuelSeconds: u.flight.enduranceSeconds, returnReason: null, readyAt: 0, altitudeM: u.flight.altitudeM ?? null }
    : null;
  const position = flight ? { lon: flight.base.lon, lat: flight.base.lat } : u.position;
  const fuelRangeKm = flight ? null : (u.fuelRangeKm ?? null);
  const cargo = cargoCapacityT(u);
  return {
    ...u,
    position,
    heightM: u.heightM ?? null,
    orders: [],
    readyAt: u.readyAt !== undefined && u.readyAt !== null && u.readyAt > 0 ? u.readyAt : null,
    suppression: 0,
    broken: false,
    firing: [],
    flight,
    fuelRangeKm,
    fuel: fuelRangeKm === null ? null : 1,
    cargo: cargo > 0 ? cargo : null,
    resupplying: null,
    shortages: {},
    embarked: (u.embarked ?? []).map((e) => startUnit({ ...e, position: { lon: position.lon, lat: position.lat }, readyAt: null })),
  };
}

/** Record an event stamped with the current tick and time. */
export function emit(world: WorldState, type: string, payload?: Record<string, unknown>): void {
  world.events.push(payload ? { tick: world.tick, time: world.time, type, payload } : { tick: world.tick, time: world.time, type });
}

/** Run every system once, in order, then advance the clock by one tick. */
export function step(world: WorldState, systems: readonly System[], ctx: SimContext): void {
  for (const system of systems) system(world, ctx);
  world.tick += 1;
  world.time = world.tick * world.tickSeconds;
}

export function runTicks(world: WorldState, systems: readonly System[], ctx: SimContext, ticks: number): void {
  for (let i = 0; i < ticks; i++) step(world, systems, ctx);
}

/** Deep copy via JSON; doubles as a check that the state stays serialisable. */
export function cloneWorld(world: WorldState): WorldState {
  return cloneData(world);
}

export function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

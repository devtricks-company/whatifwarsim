import { createRng } from "./rng";
import { cargoCapacityT } from "../supply/levels";
import type { FlightState, MinefieldState, SimContext, System, UnitSpec, UnitState, WorldState } from "./types";

export const DEFAULT_TICK_SECONDS = 5;

/** A minefield laid before H-hour, as given to `createWorld`: the enemy does not know of it. */
export type MinefieldSpec = Pick<MinefieldState, "side" | "weapon" | "position" | "radiusM" | "mines">;

export interface CreateWorldOptions {
  seed: number;
  tickSeconds?: number;
  units?: UnitSpec[];
  minefields?: MinefieldSpec[];
}

export function createWorld({ seed, tickSeconds = DEFAULT_TICK_SECONDS, units = [], minefields = [] }: CreateWorldOptions): WorldState {
  return {
    seed,
    tick: 0,
    time: 0,
    tickSeconds,
    rng: createRng(seed),
    units: cloneData(units).map(startUnit),
    missiles: [],
    minefields: cloneData(minefields).map((f, i) => ({ id: `f${i + 1}`, ...f, laid: f.mines, discovered: false, swept: 0 })),
    events: [],
    nextOrderId: 1,
    nextMissileId: 1,
    nextMinefieldId: minefields.length + 1,
    contacts: { attacker: [], defender: [] },
    ai: { attacker: null, defender: null },
  };
}

/** A unit as it starts: full loads, no orders; the units aboard a landing ship start where it is. */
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
    suppression: 0,
    broken: false,
    firing: [],
    flight,
    fuelRangeKm,
    fuel: fuelRangeKm === null ? null : 1,
    cargo: cargo > 0 ? cargo : null,
    resupplying: null,
    shortages: {},
    embarked: (u.embarked ?? []).map((e) => startUnit({ ...e, position: { lon: position.lon, lat: position.lat } })),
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

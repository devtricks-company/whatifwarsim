import { createRng } from "./rng";
import type { System, UnitState, WorldState } from "./types";

export const DEFAULT_TICK_SECONDS = 5;

export interface CreateWorldOptions {
  seed: number;
  tickSeconds?: number;
  units?: UnitState[];
}

export function createWorld({ seed, tickSeconds = DEFAULT_TICK_SECONDS, units = [] }: CreateWorldOptions): WorldState {
  return {
    seed,
    tick: 0,
    time: 0,
    tickSeconds,
    rng: createRng(seed),
    units: cloneData(units),
    events: [],
  };
}

/** Record an event stamped with the current tick and time. */
export function emit(world: WorldState, type: string, payload?: Record<string, unknown>): void {
  world.events.push(payload ? { tick: world.tick, time: world.time, type, payload } : { tick: world.tick, time: world.time, type });
}

/** Run every system once, in order, then advance the clock by one tick. */
export function step(world: WorldState, systems: readonly System[]): void {
  for (const system of systems) system(world);
  world.tick += 1;
  world.time = world.tick * world.tickSeconds;
}

export function runTicks(world: WorldState, systems: readonly System[], ticks: number): void {
  for (let i = 0; i < ticks; i++) step(world, systems);
}

/** Deep copy via JSON; doubles as a check that the state stays serialisable. */
export function cloneWorld(world: WorldState): WorldState {
  return cloneData(world);
}

function cloneData<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

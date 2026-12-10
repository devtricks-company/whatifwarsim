import { TerrainClass } from "@whatifsim/geo/grid";
import { describe, expect, it } from "vitest";
import {
  applyCommand,
  chance,
  cloneWorld,
  commandsFromEvents,
  createRng,
  createWorld,
  emit,
  hashState,
  movement,
  nextFloat,
  nextInt,
  nextRange,
  runTicks,
  step,
  ticksDue,
  type SimContext,
  type System,
  type TimedCommand,
  type UnitSpec,
  type WorldState,
} from "../src";
import { at, ctxWith, landUnit, makeGrid } from "./helpers";

const units: UnitSpec[] = [
  { id: "a1", side: "attacker", name: "Test unit A", position: { lon: 10, lat: 20 }, mobility: "tracked", maxSpeedKph: 60 },
  { id: "d1", side: "defender", name: "Test unit D", position: { lon: 10.5, lat: 20.5 }, mobility: "foot", maxSpeedKph: 5 },
];
const noGrid = ctxWith(null);

/** Test-only system: random drift plus occasional events, all from the world RNG. */
const drift: System = (world) => {
  for (const u of world.units) {
    u.position.lon += (nextFloat(world.rng) - 0.5) * 0.001;
    u.position.lat += (nextFloat(world.rng) - 0.5) * 0.001;
  }
  if (chance(world.rng, 0.01)) emit(world, "contact", { unit: world.units[0]?.id });
};

/**
 * Drive a world to `target` ticks through the live-play scheduler with irregular
 * frames, speed changes and pauses, applying each command before its tick.
 * A separate RNG picks the frames so the world RNG is untouched.
 */
function runLive(world: WorldState, systems: readonly System[], ctx: SimContext, target: number, commands: readonly TimedCommand[] = []): void {
  const frames = createRng(99);
  const speeds = [0, 1, 10, 60, 300, 900, 3600];
  let carrySeconds = 0;
  while (world.tick < target) {
    const speed = speeds[nextInt(frames, speeds.length)]!;
    const elapsedMs = nextRange(frames, 0, 250);
    const budget = ticksDue({ carrySeconds, elapsedMs, speed, tickSeconds: world.tickSeconds, maxTicks: 40 });
    carrySeconds = budget.carrySeconds;
    for (let i = 0; i < budget.ticks && world.tick < target; i++) runOne(world, systems, ctx, commands);
  }
}

/** Apply the commands due before this tick, then run it. */
function runOne(world: WorldState, systems: readonly System[], ctx: SimContext, commands: readonly TimedCommand[]): void {
  for (const c of commands) if (c.tick === world.tick) applyCommand(world, ctx, c.command);
  step(world, systems, ctx);
}

describe("engine determinism", () => {
  it("same seed gives an identical state after many ticks", () => {
    const a = createWorld({ seed: 42, units });
    const b = createWorld({ seed: 42, units });
    runTicks(a, [drift], noGrid, 2000);
    runTicks(b, [drift], noGrid, 2000);
    expect(hashState(a)).toBe(hashState(b));
    expect(a.events.length).toBeGreaterThan(0);
  });

  it("different seeds diverge", () => {
    const a = createWorld({ seed: 1, units });
    const b = createWorld({ seed: 2, units });
    runTicks(a, [drift], noGrid, 100);
    runTicks(b, [drift], noGrid, 100);
    expect(hashState(a)).not.toBe(hashState(b));
  });

  it("a saved snapshot resumes exactly like an uninterrupted run", () => {
    const continuous = createWorld({ seed: 7, units });
    runTicks(continuous, [drift], noGrid, 1000);

    const first = createWorld({ seed: 7, units });
    runTicks(first, [drift], noGrid, 500);
    const resumed = cloneWorld(first);
    runTicks(resumed, [drift], noGrid, 500);

    expect(hashState(resumed)).toBe(hashState(continuous));
  });

  it("pausing and changing speed do not change the outcome", () => {
    const target = 1500;
    const continuous = createWorld({ seed: 11, units });
    runTicks(continuous, [drift], noGrid, target);
    const live = createWorld({ seed: 11, units });
    runLive(live, [drift], noGrid, target);
    expect(hashState(live)).toBe(hashState(continuous));
  });

  it("advances simulated time by tickSeconds per step", () => {
    const w = createWorld({ seed: 3, tickSeconds: 5 });
    runTicks(w, [], noGrid, 12);
    expect(w.tick).toBe(12);
    expect(w.time).toBe(60);
  });

  it("does not share unit objects with the input", () => {
    const w = createWorld({ seed: 3, units });
    runTicks(w, [drift], noGrid, 10);
    expect(units[0]?.position).toEqual({ lon: 10, lat: 20 });
  });
});

describe("determinism with orders on terrain", () => {
  // Forest, a lake with one gap, and a road: enough to make routes bend and speeds change.
  const grid = makeGrid(40, 30, {
    terrain: (c, r) => (c === 20 && r > 3 ? TerrainClass.Water : (c + r) % 5 === 0 ? TerrainClass.Forest : TerrainClass.Open),
    road: (c, r) => r === 12 && c !== 20,
    elevation: (c, r) => 20 * ((c * 7 + r * 3) % 11),
  });
  const ctx = ctxWith(grid);
  const start = (): WorldState =>
    createWorld({
      seed: 5,
      units: [landUnit("t", at(grid, 2, 10)), landUnit("w", at(grid, 3, 25), { mobility: "wheeled" }), landUnit("f", at(grid, 5, 5), { mobility: "foot", maxSpeedKph: 5 })],
    });
  const commands: TimedCommand[] = [
    { tick: 0, command: { kind: "setOrders", unit: "t", orders: [{ kind: "move", to: at(grid, 35, 25) }] } },
    { tick: 0, command: { kind: "setOrders", unit: "w", orders: [{ kind: "move", to: at(grid, 37, 3) }] } },
    { tick: 40, command: { kind: "addOrders", unit: "t", orders: [{ kind: "move", to: at(grid, 30, 2) }] } },
    { tick: 75, command: { kind: "setOrders", unit: "w", orders: [{ kind: "move", to: at(grid, 10, 28) }] } },
    { tick: 90, command: { kind: "setOrders", unit: "f", orders: [{ kind: "move", to: at(grid, 25, 15) }] } },
    { tick: 300, command: { kind: "setOrders", unit: "t", orders: [] } },
  ];
  const target = 1200;

  const continuous = start();
  while (continuous.tick < target) runOne(continuous, [movement], ctx, commands);

  it("orders given at set ticks give the same result with pauses and speed changes", () => {
    const live = start();
    runLive(live, [movement], ctx, target, commands);
    expect(hashState(live)).toBe(hashState(continuous));
    expect(continuous.events.filter((e) => e.type === "orderCompleted").length).toBeGreaterThan(0);
  });

  it("a run replays exactly from its start state and the commands in its event log", () => {
    const logged = commandsFromEvents(continuous.events);
    expect(logged).toEqual(commands);
    const replay = start();
    while (replay.tick < target) runOne(replay, [movement], ctx, logged);
    expect(hashState(replay)).toBe(hashState(continuous));
  });

  it("a snapshot taken mid-route resumes exactly", () => {
    const first = start();
    while (first.tick < 200) runOne(first, [movement], ctx, commands);
    const resumed = cloneWorld(first);
    while (resumed.tick < target) runOne(resumed, [movement], ctx, commands);
    expect(hashState(resumed)).toBe(hashState(continuous));
  });
});

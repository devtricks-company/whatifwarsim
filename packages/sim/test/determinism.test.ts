import { describe, expect, it } from "vitest";
import {
  chance,
  cloneWorld,
  createRng,
  createWorld,
  emit,
  hashState,
  nextFloat,
  nextInt,
  nextRange,
  runTicks,
  ticksDue,
  type System,
  type UnitState,
} from "../src";

const units: UnitState[] = [
  { id: "a1", side: "attacker", name: "Test unit A", position: { lon: 10, lat: 20 } },
  { id: "d1", side: "defender", name: "Test unit D", position: { lon: 10.5, lat: 20.5 } },
];

/** Test-only system: random drift plus occasional events, all from the world RNG. */
const drift: System = (world) => {
  for (const u of world.units) {
    u.position.lon += (nextFloat(world.rng) - 0.5) * 0.001;
    u.position.lat += (nextFloat(world.rng) - 0.5) * 0.001;
  }
  if (chance(world.rng, 0.01)) emit(world, "contact", { unit: world.units[0]?.id });
};

describe("engine determinism", () => {
  it("same seed gives an identical state after many ticks", () => {
    const a = createWorld({ seed: 42, units });
    const b = createWorld({ seed: 42, units });
    runTicks(a, [drift], 2000);
    runTicks(b, [drift], 2000);
    expect(hashState(a)).toBe(hashState(b));
    expect(a.events.length).toBeGreaterThan(0);
  });

  it("different seeds diverge", () => {
    const a = createWorld({ seed: 1, units });
    const b = createWorld({ seed: 2, units });
    runTicks(a, [drift], 100);
    runTicks(b, [drift], 100);
    expect(hashState(a)).not.toBe(hashState(b));
  });

  it("a saved snapshot resumes exactly like an uninterrupted run", () => {
    const continuous = createWorld({ seed: 7, units });
    runTicks(continuous, [drift], 1000);

    const first = createWorld({ seed: 7, units });
    runTicks(first, [drift], 500);
    const resumed = cloneWorld(first);
    runTicks(resumed, [drift], 500);

    expect(hashState(resumed)).toBe(hashState(continuous));
  });

  it("pausing and changing speed do not change the outcome", () => {
    const target = 1500;
    const continuous = createWorld({ seed: 11, units });
    runTicks(continuous, [drift], target);

    // Drive a second world through the live-play scheduler with irregular frames,
    // speed changes and pauses. A separate RNG picks the frames so the world RNG is untouched.
    const live = createWorld({ seed: 11, units });
    const frames = createRng(99);
    const speeds = [0, 1, 10, 60, 300, 900, 3600];
    let carrySeconds = 0;
    while (live.tick < target) {
      const speed = speeds[nextInt(frames, speeds.length)]!;
      const elapsedMs = nextRange(frames, 0, 250);
      const budget = ticksDue({ carrySeconds, elapsedMs, speed, tickSeconds: live.tickSeconds, maxTicks: 40 });
      carrySeconds = budget.carrySeconds;
      runTicks(live, [drift], Math.min(budget.ticks, target - live.tick));
    }

    expect(hashState(live)).toBe(hashState(continuous));
  });

  it("advances simulated time by tickSeconds per step", () => {
    const w = createWorld({ seed: 3, tickSeconds: 5 });
    runTicks(w, [], 12);
    expect(w.tick).toBe(12);
    expect(w.time).toBe(60);
  });

  it("does not share unit objects with the input", () => {
    const w = createWorld({ seed: 3, units });
    runTicks(w, [drift], 10);
    expect(units[0]?.position).toEqual({ lon: 10, lat: 20 });
  });
});

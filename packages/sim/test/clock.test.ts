import { describe, expect, it } from "vitest";
import { ticksDue } from "../src";

const base = { carrySeconds: 0, elapsedMs: 0, speed: 1, tickSeconds: 5, maxTicks: 1000 };

describe("ticksDue", () => {
  it("runs no tick until a full tick of simulated time has passed", () => {
    expect(ticksDue({ ...base, elapsedMs: 4000 })).toEqual({ ticks: 0, carrySeconds: 4 });
    expect(ticksDue({ ...base, carrySeconds: 4, elapsedMs: 1000 })).toEqual({ ticks: 1, carrySeconds: 0 });
  });

  it("scales wall-clock time by speed", () => {
    // 1 s of wall clock at 60× = 60 s simulated = 12 ticks of 5 s.
    expect(ticksDue({ ...base, elapsedMs: 1000, speed: 60 })).toEqual({ ticks: 12, carrySeconds: 0 });
    // 16 ms at 3600× = 57.6 s = 11 ticks + 2.6 s carried.
    const r = ticksDue({ ...base, elapsedMs: 16, speed: 3600 });
    expect(r.ticks).toBe(11);
    expect(r.carrySeconds).toBeCloseTo(2.6, 9);
  });

  it("drops the backlog beyond maxTicks", () => {
    expect(ticksDue({ ...base, elapsedMs: 60_000, speed: 3600, maxTicks: 50 })).toEqual({ ticks: 50, carrySeconds: 0 });
  });

  it("treats paused (speed 0) and negative elapsed time as no progress", () => {
    expect(ticksDue({ ...base, carrySeconds: 3, elapsedMs: 5000, speed: 0 })).toEqual({ ticks: 0, carrySeconds: 3 });
    expect(ticksDue({ ...base, carrySeconds: 3, elapsedMs: -500 })).toEqual({ ticks: 0, carrySeconds: 3 });
  });

  it("rejects a non-positive tick length", () => {
    expect(() => ticksDue({ ...base, tickSeconds: 0 })).toThrow();
  });
});

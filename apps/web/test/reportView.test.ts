import type { SimEvent } from "@whatifsim/sim";
import { describe, expect, it } from "vitest";
import { countTicks, eventGroup, eventSide, lossesAt, lossRows, percent, spanEnd, timeTicks } from "../src/report/view";

const event = (type: string, payload: Record<string, unknown> = {}): SimEvent => ({ tick: 0, time: 0, type, payload });

describe("report view", () => {
  it("puts time ticks a round step apart from H-hour, never more than asked for", () => {
    expect(timeTicks(8750, 7)).toEqual([0, 1800, 3600, 5400, 7200]);
    expect(timeTicks(600, 6)).toEqual([0, 300, 600]);
    expect(timeTicks(3 * 86400, 4)).toEqual([0, 86400, 2 * 86400, 3 * 86400]);
    for (const [end, max] of [
      [10, 2],
      [8750, 3],
      [100000, 12],
    ] as const) {
      const ticks = timeTicks(end, max);
      expect(ticks[0]).toBe(0);
      expect(ticks.length).toBeLessThanOrEqual(max);
      expect(ticks.at(-1)!).toBeLessThanOrEqual(end);
    }
  });

  it("puts count ticks 1, 2 or 5 times a power of ten apart, reaching the largest value", () => {
    expect(countTicks(21)).toEqual([0, 10, 20, 30]);
    expect(countTicks(3)).toEqual([0, 1, 2, 3]);
    expect(countTicks(140)).toEqual([0, 50, 100, 150]);
    expect(countTicks(0)).toEqual([0, 1]);
    // Small counts: whole ticks, never repeated.
    expect(countTicks(2)).toEqual([0, 1, 2]);
    expect(countTicks(1)).toEqual([0, 1]);
    expect(countTicks(7)).toEqual([0, 2, 4, 6, 8]);
  });

  it("lists each side's platform types land first, then air, then sea, most lost first", () => {
    const rows = lossRows(
      {
        platforms: {
          tank: { name: "Tank", domain: "land" },
          ifv: { name: "IFV", domain: "land" },
          jet: { name: "Jet", domain: "air" },
          ship: { name: "Frigate", domain: "sea" },
        },
        brought: { attacker: { ship: 1, jet: 4, tank: 10, ifv: 12 }, defender: {} },
        lost: { attacker: { jet: 2, ifv: 5, tank: 1 }, defender: {} },
      },
      "attacker",
    );
    expect(rows.map((r) => [r.name, r.lost, r.brought])).toEqual([
      ["IFV", 5, 12],
      ["Tank", 1, 10],
      ["Jet", 2, 4],
      ["Frigate", 0, 1],
    ]);
  });

  it("reads the losses at any time from the steps of the series", () => {
    const series = [
      { time: 0, lost: { attacker: 0, defender: 0 } },
      { time: 100, lost: { attacker: 2, defender: 0 } },
      { time: 300, lost: { attacker: 2, defender: 5 } },
    ];
    expect(lossesAt(series, 50)).toEqual({ attacker: 0, defender: 0 });
    expect(lossesAt(series, 100)).toEqual({ attacker: 2, defender: 0 });
    expect(lossesAt(series, 999)).toEqual({ attacker: 2, defender: 5 });
    expect(spanEnd([{ from: 0, holder: "defender", contested: false }, { from: 60, holder: "attacker", contested: false }], 0, 500)).toBe(60);
    expect(spanEnd([{ from: 0, holder: "defender", contested: false }], 0, 500)).toBe(500);
  });

  it("groups the timeline's events and finds whose they are", () => {
    const units = { u1: { side: "defender" as const, name: "Armour", flight: false } };
    expect(eventGroup(event("objectiveTaken"))).toBe("control");
    expect(eventGroup(event("unitDestroyed"))).toBe("losses");
    expect(eventGroup(event("arrived"))).toBe("arrivals");
    expect(eventGroup(event("phaseStarted"))).toBe("plans");
    expect(eventSide(event("unitBroken", { unit: "u1" }), units)).toBe("defender");
    expect(eventSide(event("objectiveContested", { objective: "o" }), units)).toBeNull();
    expect(eventSide(event("outcome", { winner: "attacker" }), units)).toBe("attacker");
    expect(eventSide(event("command", { command: { kind: "setAi", side: "defender", enabled: true } }), units)).toBe("defender");
    expect([percent(0), percent(0.001), percent(0.274), percent(1)]).toEqual(["0%", "<1%", "27%", "100%"]);
  });
});

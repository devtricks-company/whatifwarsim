import { beforeEach, describe, expect, it } from "vitest";
import { batchScenario, batchSeed, decides, runOnce, type RunSummary } from "../src/odds/batch";
import { inlineRunner } from "../src/odds/runners";
import { quantile, spread, summarize, timeBins, wilson } from "../src/odds/stats";
import { demoScenario } from "../src/scenario";
import { NO_OBJECTIVES, oddsKey, setBatchRunners, useOddsStore } from "../src/state/oddsStore";
import { useScenarioStore } from "../src/state/scenarioStore";

const demo = () => demoScenario(null);

/** Resolves once the odds store's batch is no longer running. */
function settled(): Promise<void> {
  return new Promise((resolve) => {
    if (useOddsStore.getState().status !== "running") return resolve();
    const off = useOddsStore.subscribe((s) => {
      if (s.status !== "running") {
        off();
        resolve();
      }
    });
  });
}

describe("batch runs", () => {
  it("gives run 1 the scenario's own seed and every other run its own", () => {
    expect(batchSeed(42, 0)).toBe(42);
    const seeds = Array.from({ length: 200 }, (_, i) => batchSeed(42, i));
    expect(new Set(seeds).size).toBe(200);
    expect(batchSeed(42, 7)).toBe(batchSeed(42, 7));
    expect(batchSeed(43, 7)).not.toBe(batchSeed(42, 7));
  });

  it("hands the sides the player plays to the computer, keeping their doctrines, unless the plan alone plays them", () => {
    const scenario = demo();
    expect(scenario.sides.attacker.controller).toBe("player");
    const both = batchScenario(scenario, "planThenComputer");
    expect(both.sides.attacker).toEqual({ ...scenario.sides.attacker, controller: "computer" });
    expect(both.sides.defender).toEqual(scenario.sides.defender);
    expect(batchScenario(scenario, "planOnly")).toBe(scenario);
    expect(scenario.sides.attacker.controller).toBe("player");
  });

  it("plays a run to its outcome, the same way every time for the same seed", () => {
    const scenario = batchScenario(demo(), "planThenComputer");
    const a = runOnce(scenario, null, 3, batchSeed(scenario.seed, 3));
    expect(a.index).toBe(3);
    expect(a.outcome.time).toBeGreaterThan(0);
    expect(a.outcome.reason).toBe(a.outcome.winner === "attacker" ? "held" : "timeLimit");
    expect(Object.values(a.lost.attacker).reduce((x, y) => x + y, 0)).toBeGreaterThan(0);
    expect(a.platforms["generic-mbt"]).toMatchObject({ domain: "land" });
    expect(runOnce(scenario, null, 3, a.seed)).toEqual(a);
    expect(JSON.parse(JSON.stringify(a))).toEqual(a);
  });

  it("refuses a scenario that is never decided", () => {
    const scenario = { ...demo(), objectives: [] };
    expect(decides(scenario)).toBe(false);
    expect(decides(demo())).toBe(true);
    expect(() => runOnce(scenario, null, 0, 1)).toThrow(/no objectives/);
  });
});

describe("odds statistics", () => {
  it("gives the 95% Wilson range of a share", () => {
    const r = wilson(62, 100);
    expect(r.low).toBeCloseTo(0.5221, 3);
    expect(r.high).toBeCloseTo(0.709, 3);
    expect(wilson(0, 20).low).toBe(0);
    expect(wilson(0, 20).high).toBeCloseTo(0.1611, 3);
    expect(wilson(20, 20).high).toBe(1);
    expect(wilson(0, 0)).toEqual({ low: 0, high: 1 });
  });

  it("finds quantiles between values as spreadsheets do, and the spread of a figure", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([10, 20, 30, 40, 50], 0.1)).toBe(14);
    expect(spread([5, 1, 3])).toEqual({ min: 1, p10: 1.4, median: 3, p90: 4.6, max: 5 });
  });

  it("counts times into round bins, keeping empty ones between", () => {
    const bins = timeBins([7300, 7310, 7900, 9000], 12);
    expect(bins[0]!.from).toBeLessThanOrEqual(7300);
    expect(bins.at(-1)!.to).toBeGreaterThan(9000);
    expect(bins.reduce((n, b) => n + b.count, 0)).toBe(4);
    expect(bins.length).toBeLessThanOrEqual(12);
    for (let i = 1; i < bins.length; i++) expect(bins[i]!.from).toBe(bins[i - 1]!.to);
    expect(bins.some((b) => b.count === 0)).toBe(true);
    expect(timeBins([], 10)).toEqual([]);
    expect(timeBins([600, 600], 10)).toEqual([{ from: 600, to: 660, count: 2 }]);
  });

  it("adds up runs: wins, the attacker's times, and each side's losses overall and by type", () => {
    const run = (index: number, winner: "attacker" | "defender", time: number, tanks: number): RunSummary => ({
      index,
      seed: index,
      outcome: { winner, time, reason: winner === "attacker" ? "held" : "timeLimit" },
      held: winner === "attacker" ? 2 : 0,
      brought: { attacker: { tank: 10, jet: 4 }, defender: { tank: 8 } },
      lost: { attacker: { tank: tanks, jet: 1 }, defender: { tank: 8 - tanks } },
      platforms: { tank: { name: "Tank", domain: "land" }, jet: { name: "Jet", domain: "air" } },
    });
    const s = summarize([run(0, "attacker", 7200, 2), run(1, "defender", 86400, 6), run(2, "attacker", 9000, 4)])!;
    expect(s.runs).toBe(3);
    expect(s.wins).toEqual({ attacker: 2, defender: 1 });
    expect(s.attackerShare).toBeCloseTo(2 / 3);
    expect(s.winTimes).toEqual([7200, 9000]);
    expect(s.winTime!.median).toBe(8100);
    expect(s.lost.attacker).toMatchObject({ min: 3, median: 5, max: 7 });
    expect(s.brought).toEqual({ attacker: 14, defender: 8 });
    expect(s.byType.attacker.map((t) => [t.name, t.lost.median, t.brought])).toEqual([
      ["Tank", 4, 10],
      ["Jet", 1, 4],
    ]);
    expect(summarize([])).toBeNull();
  });
});

describe("odds store", () => {
  beforeEach(() => {
    setBatchRunners(inlineRunner, 3);
    useScenarioStore.getState().loadScenario(demo(), null, "demo");
    useOddsStore.setState({ runCount: 20, players: "planThenComputer", status: "idle", runs: [], basis: null, error: null });
  });

  it("plays the scenario as many times as asked, on several runners, and the odds do not depend on how many", async () => {
    useOddsStore.getState().start();
    expect(useOddsStore.getState().status).toBe("running");
    await settled();
    const first = useOddsStore.getState();
    expect(first.status).toBe("done");
    expect(first.runs).toHaveLength(20);
    expect(new Set(first.runs.map((r) => r.index)).size).toBe(20);
    expect(first.basis).toMatchObject({ players: "planThenComputer", played: ["attacker"] });
    expect(first.basis!.victory.needed).toBeGreaterThan(0);

    setBatchRunners(inlineRunner, 1);
    useOddsStore.getState().start();
    await settled();
    const byIndex = (runs: readonly RunSummary[]) => [...runs].sort((a, b) => a.index - b.index);
    expect(byIndex(useOddsStore.getState().runs)).toEqual(byIndex(first.runs));
  });

  it("stops when asked, keeping the runs back so far, and drops any that come later", async () => {
    useOddsStore.setState({ runCount: 100 });
    useOddsStore.getState().start();
    await new Promise<void>((resolve) => {
      const off = useOddsStore.subscribe((s) => {
        if (s.runs.length >= 4) {
          off();
          resolve();
        }
      });
    });
    useOddsStore.getState().stop();
    const kept = useOddsStore.getState().runs.length;
    expect(useOddsStore.getState().status).toBe("stopped");
    await new Promise((r) => setTimeout(r, 50));
    expect(useOddsStore.getState().runs.length).toBe(kept);
    expect(kept).toBeLessThan(100);
  });

  it("refuses a scenario with no objectives", () => {
    useScenarioStore.getState().loadScenario({ ...demo(), objectives: [] }, null, "custom");
    useOddsStore.getState().start();
    expect(useOddsStore.getState()).toMatchObject({ status: "idle", error: NO_OBJECTIVES });
  });

  it("reports a run that fails, and stops the batch", async () => {
    setBatchRunners((scenario, grid, events) => {
      const inner = inlineRunner(scenario, grid, events);
      return { run: (index, seed) => (index === 5 ? setTimeout(() => events.error(index, "boom"), 0) : inner.run(index, seed)), terminate: inner.terminate };
    }, 2);
    useOddsStore.getState().start();
    await settled();
    expect(useOddsStore.getState()).toMatchObject({ status: "error", error: "Run 6 failed: boom" });
  });

  it("keys the odds by the scenario as the batch plays it", () => {
    const scenario = demo();
    expect(oddsKey(scenario, "planOnly")).not.toBe(oddsKey(scenario, "planThenComputer"));
    expect(oddsKey(scenario, "planOnly")).toBe(oddsKey(demo(), "planOnly"));
    expect(oddsKey({ ...scenario, seed: scenario.seed + 1 }, "planOnly")).not.toBe(oddsKey(scenario, "planOnly"));
    const both = { ...scenario, sides: { ...scenario.sides, attacker: { ...scenario.sides.attacker, controller: "computer" as const } } };
    // With no side played by the player, the setting changes nothing.
    expect(oddsKey(both, "planOnly")).toBe(oddsKey(both, "planThenComputer"));
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { describeAssumption, genericDataOnly, scenarioDataGeneric } from "../src/assumptions/list";
import type { Assumption } from "../src/assumptions/overrides";
import type { RunSummary } from "../src/odds/batch";
import { compareShares, pairCorrelation, pairRuns, shareDifference, whatDiffers, type BatchSetup } from "../src/odds/compare";
import { pairedText, points, verdict } from "../src/odds/OddsCompare";
import { inlineRunner } from "../src/odds/runners";
import { summarize } from "../src/odds/stats";
import { escapeHtml, reportFileName, reportPage } from "../src/report/exportReport";
import { demoScenario } from "../src/scenario";
import { setBatchRunners, useOddsStore } from "../src/state/oddsStore";
import { useRunStore } from "../src/state/runStore";
import { useScenarioStore } from "../src/state/scenarioStore";

const demo = () => demoScenario(null);

/** Runs numbered from 0, with these seeds, won by the attacker where `wins` says. */
function runs(wins: readonly boolean[], seed = (i: number) => 1000 + i): RunSummary[] {
  return wins.map((w, index) => ({
    index,
    seed: seed(index),
    outcome: { winner: w ? "attacker" : "defender", time: w ? 7200 + index : 86400, reason: w ? "held" : "timeLimit" },
    held: w ? 2 : 0,
    brought: { attacker: { tank: 10 }, defender: { tank: 8 } },
    lost: { attacker: { tank: 3 }, defender: { tank: w ? 8 : 2 } },
    platforms: { tank: { name: "Tank", domain: "land" } },
  }));
}

const tankGunPk: Assumption = { kind: "weapon", id: "generic-tank-gun", field: "pk", key: "heavy-armor", value: 0.9 };

describe("comparing two batches of odds", () => {
  it("gives Newcombe's 95% range for the difference of two independent shares", () => {
    // Newcombe (1998), example (a): 56/70 against 48/80, a difference of 0.2, range 0.0524 to 0.3339.
    const d = shareDifference({ k: 48, n: 80 }, { k: 56, n: 70 });
    expect(d.diff).toBeCloseTo(0.2, 10);
    expect(d.low).toBeCloseTo(0.0524, 3);
    expect(d.high).toBeCloseTo(0.3339, 3);
    const none = shareDifference({ k: 0, n: 10 }, { k: 10, n: 10 });
    expect(none.high).toBeLessThanOrEqual(1);
    expect(none.low).toBeGreaterThan(0);
  });

  it("pairs runs with the same number and seed, and narrows the range when their outcomes go together", () => {
    const kept = runs([true, true, false, false, true, false, true, true]);
    const latest = runs([true, true, true, false, true, false, true, false]);
    const p = pairRuns(kept, latest)!;
    expect(p).toEqual({ pairs: 8, both: 4, onlyKept: 1, onlyLatest: 1, neither: 2 });
    expect(pairCorrelation(p)).toBeGreaterThan(0);
    const paired = compareShares(kept, latest);
    expect(paired.pairs).toEqual(p);
    const unpaired = shareDifference({ k: 5, n: 8 }, { k: 5, n: 8 });
    expect(paired.diff).toBe(0);
    expect(paired.high - paired.low).toBeLessThan(unpaired.high - unpaired.low);
    expect(pairRuns(kept, runs([true, false], (i) => 9 + i))).toBeNull();
    expect(compareShares(kept, runs([true, false], (i) => 9 + i)).pairs).toBeNull();
  });

  it("compares run by run over the smaller batch when its every run has a pair", () => {
    const kept = runs(Array.from({ length: 20 }, (_, i) => i % 2 === 0));
    const latest = runs(Array.from({ length: 10 }, () => true));
    const d = compareShares(kept, latest);
    expect(d.pairs).toMatchObject({ pairs: 10, both: 5, onlyLatest: 5, onlyKept: 0 });
    expect(d.diff).toBeCloseTo(0.5);
  });

  it("says how far apart the shares are, and whether chance alone could explain it", () => {
    const keptRuns = runs(Array.from({ length: 100 }, (_, i) => i < 50));
    const latestRuns = runs(Array.from({ length: 100 }, (_, i) => i < 80));
    const [kept, latest] = [summarize(keptRuns)!, summarize(latestRuns)!];
    const text = verdict(kept, latest, compareShares(keptRuns, latestRuns));
    expect(text).toMatch(/^The attacker won 30 percentage points more often in the latest runs \(80%, against 50%; 95% range \+\d+ to \+\d+ points\): more than chance/);
    const close = runs(Array.from({ length: 100 }, (_, i) => i < 52));
    expect(verdict(kept, summarize(close)!, compareShares(keptRuns, close))).toMatch(/difference of \+2 percentage points \(95% range −\d+ to \+\d+ points\), within what chance alone gives/);
    expect(points(-0.081)).toBe("−8");
    expect(points(0.004)).toBe("0");
    expect(pairedText({ pairs: 100, both: 50, onlyKept: 0, onlyLatest: 30, neither: 20 })).toMatch(/won 30 only in the latest batch and 0 only in the kept one; the other 70 ended the same way/);
  });

  it("says what differs between the two scenarios", () => {
    const base = demo();
    const setup = (scenario = base, players: BatchSetup["players"] = "planThenComputer", grid: unknown = null): BatchSetup => ({ scenario, players, grid });
    expect(whatDiffers(setup(), setup())).toEqual([]);

    const unit = base.units[0]!;
    const changed = {
      ...base,
      sides: { ...base.sides, attacker: { ...base.sides.attacker, doctrine: "rapid-advance" } },
      units: [{ ...unit, orders: [] }, ...base.units.slice(2)],
      seed: base.seed + 1,
      assumptions: [tankGunPk],
    };
    const lines = whatDiffers(setup(), setup(changed, "planOnly"));
    expect(lines).toContain('How your sides are played: "Plan, then the computer", now "Plan only"');
    expect(lines.some((l) => /^Attacker's doctrine: Deliberate attack, now /.test(l))).toBe(true);
    expect(lines).toContain("Forces: 1 unit removed");
    if (unit.orders.length > 0) expect(lines).toContain("Opening orders of 1 unit");
    expect(lines).toContain("The seed: every run had other random draws");
    expect(lines).toContain("Generic large-calibre tank gun: kill chance per shot: heavy armour, 0.5 (the data's), now 0.9");
    expect(whatDiffers(setup(changed), setup({ ...changed, assumptions: [{ ...tankGunPk, value: 0.7 }] }))).toEqual([
      "Generic large-calibre tank gun: kill chance per shot: heavy armour, 0.9, now 0.7",
    ]);
    expect(whatDiffers(setup(base, "planThenComputer", {}), setup(base, "planThenComputer", {}))).toEqual(["The baked terrain"]);
  });
});

describe("keeping odds to compare", () => {
  beforeEach(() => {
    setBatchRunners(inlineRunner, 2);
    useScenarioStore.getState().loadScenario(demo(), null, "demo");
    useOddsStore.setState({ runCount: 20, players: "planThenComputer", status: "idle", runs: [], basis: null, error: null, kept: null });
  });

  const settled = () =>
    new Promise<void>((resolve) => {
      if (useOddsStore.getState().status !== "running") return resolve();
      const off = useOddsStore.subscribe((s) => {
        if (s.status !== "running") {
          off();
          resolve();
        }
      });
    });

  it("keeps a finished batch, with the scenario it played, until dropped", async () => {
    const odds = useOddsStore.getState;
    odds().keep();
    expect(odds().kept).toBeNull();
    odds().start();
    odds().keep();
    expect(odds().kept).toBeNull();
    await settled();
    odds().keep();
    const kept = odds().kept!;
    expect(kept.runs).toHaveLength(20);
    expect(kept.basis.scenario.assumptions).toEqual([]);

    useScenarioStore.getState().setAssumption({ kind: "combat", id: "standard", field: "directFireShare", value: 0.01 });
    odds().start();
    await settled();
    expect(odds().kept).toBe(kept);
    expect(odds().basis).not.toBe(kept.basis);
    expect(odds().basis!.scenario.assumptions).toHaveLength(1);
    const d = compareShares(kept.runs, odds().runs);
    expect(d.pairs?.pairs).toBe(20);
    expect(whatDiffers(kept.basis, odds().basis!)).toEqual([
      "Standard ground combat model: direct fire: share of rate as aimed shots, 0.05 (the data's), now 0.01",
    ]);
    odds().dropKept();
    expect(odds().kept).toBeNull();
  });
});

describe("report notes and export", () => {
  it("describes a changed number, and knows when a scenario's data is all generic", () => {
    expect(describeAssumption(tankGunPk)).toEqual({
      key: "weapon/generic-tank-gun/pk/heavy-armor",
      record: "Generic large-calibre tank gun",
      label: "Kill chance per shot: heavy armour",
      unit: "",
      base: 0.5,
      value: 0.9,
    });
    expect(scenarioDataGeneric(demo())).toBe(true);
    expect(genericDataOnly(["generic-mbt"], [null, "XSA", "GRC"])).toBe(true);
  });

  it("keeps what a run started with", () => {
    useRunStore.getState().beginRun(7, null, { sides: demo().sides, title: "Raid", assumptions: [tankGunPk] });
    expect(useRunStore.getState()).toMatchObject({ runId: 7, title: "Raid", assumptions: [tankGunPk], airbases: [] });
    useRunStore.getState().beginRun(8, null, { sides: demo().sides });
    expect(useRunStore.getState()).toMatchObject({ title: "", assumptions: [] });
  });

  it("writes a standalone page, with the title and styles made safe", () => {
    const page = reportPage({
      title: 'Odds: "Raid" <night>',
      body: '<article class="report-doc"><h1>Odds</h1></article>',
      css: ".a { color: red; } </style><script>",
      exportedAt: new Date("2026-12-11T09:30:00Z"),
      engine: "0.17.0",
    });
    expect(page.startsWith("<!DOCTYPE html>")).toBe(true);
    expect(page).toContain("<title>Odds: &quot;Raid&quot; &lt;night&gt;</title>");
    expect(page).toContain("Saved from WhatIfSim (engine 0.17.0) on 2026-12-11 09:30 UTC.");
    expect(page).toContain('<div class="report-view"><article class="report-doc"><h1>Odds</h1></article></div>');
    expect(page).not.toMatch(/<\/style><script>/);
    expect(page.match(/<\/style>/g)).toHaveLength(1);
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;");
  });

  it("names the file after the scenario and the report", () => {
    expect(reportFileName("Demo operation", "odds")).toBe("demo-operation-odds.html");
    expect(reportFileName("  ", "report")).toBe("scenario-report.html");
    expect(reportFileName("Raid: night/day", "assumptions")).toBe("raid-nightday-assumptions.html");
  });
});

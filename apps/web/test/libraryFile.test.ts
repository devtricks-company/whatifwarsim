import type { TheaterGrid } from "@whatifsim/geo";
import { describe, expect, it } from "vitest";
import { checkGrid, checkScenario, decodeScenarioFile, encodeScenarioFile, scenarioFileName, type SavedScenario } from "../src/library";
import { blankScenario, demoScenario, SCENARIO_FORMAT, type Scenario } from "../src/scenario";
import { coastalGrid } from "./fixtures";

const grid = coastalGrid();

function saved(scenario: Scenario = demoScenario(grid), g: TheaterGrid | null = grid): SavedScenario {
  return { name: "Raid", description: "Two objectives.", savedAt: "2026-12-10T12:00:00.000Z", engine: "0.17.0", scenario, grid: g };
}

/** The file's text with something changed in its JSON. */
function edited(change: (file: Record<string, any>) => void): string {
  const file = JSON.parse(encodeScenarioFile(saved()));
  change(file);
  return JSON.stringify(file);
}

function refused(text: string): string {
  const result = decodeScenarioFile(text);
  if (result.ok) throw new Error("expected the file to be refused");
  return result.error;
}

describe("scenario files", () => {
  it("read back what was written: the demo with its grid, and an empty scenario without one", () => {
    for (const s of [saved(), saved(blankScenario(), null)]) {
      const result = decodeScenarioFile(encodeScenarioFile(s));
      expect(result.ok && result.value).toEqual(s);
    }
  });

  it("say what they are, in which format", () => {
    const file = JSON.parse(encodeScenarioFile(saved()));
    expect(file).toMatchObject({ app: "whatifsim", kind: "scenario", format: SCENARIO_FORMAT, name: "Raid" });
  });

  it("refuse text that is not JSON, and JSON that is not a scenario file", () => {
    expect(refused("{not json")).toMatch(/not JSON/);
    expect(refused(JSON.stringify({ hello: "world" }))).toMatch(/not a WhatIfSim scenario/);
    expect(refused(edited((f) => (f.kind = "report")))).toMatch(/not a WhatIfSim scenario/);
  });

  it("refuse a file from a newer version, saying so", () => {
    expect(refused(edited((f) => (f.format = SCENARIO_FORMAT + 1)))).toMatch(/newer version of WhatIfSim/);
  });

  it("refuse a damaged scenario, saying where", () => {
    expect(refused(edited((f) => (f.scenario.units[0].position.lat = 123)))).toMatch(/scenario\.units\.0\.position\.lat/);
    expect(refused(edited((f) => (f.scenario.units[0].orders = [{ kind: "teleport" }])))).toMatch(/scenario\.units\.0\.orders\.0/);
    expect(refused(edited((f) => (f.scenario.zones.attacker.east = f.scenario.zones.attacker.west - 1)))).toMatch(/west < east/);
    expect(refused(edited((f) => delete f.scenario.victory))).toMatch(/scenario\.victory/);
  });

  it("refuse a scenario naming a unit template, country or doctrine this app lacks, or using an id twice", () => {
    expect(refused(edited((f) => (f.scenario.units[0].template = "generic-death-star")))).toMatch(/"generic-death-star" is not one this app has/);
    expect(refused(edited((f) => (f.scenario.sides.defender.country = "ZZZ")))).toMatch(/country "ZZZ"/);
    expect(refused(edited((f) => (f.scenario.sides.attacker.doctrine = "blitz")))).toMatch(/doctrine "blitz"/);
    expect(refused(edited((f) => (f.scenario.units[1].id = f.scenario.units[0].id)))).toMatch(/Two units have the id/);
  });

  it("refuse a grid whose lists do not fit its size", () => {
    expect(refused(edited((f) => f.grid.terrain.pop()))).toMatch(/baked terrain cannot be read/);
    expect(refused(edited((f) => (f.grid.road[0] = 7)))).toMatch(/grid\.road\.0/);
  });

  it("read a file without a grid or description", () => {
    const result = decodeScenarioFile(
      edited((f) => {
        delete f.grid;
        delete f.description;
      }),
    );
    expect(result.ok && result.value.grid).toBeNull();
    expect(result.ok && result.value.description).toBe("");
  });

  it("drop keys they do not know", () => {
    const result = decodeScenarioFile(edited((f) => (f.scenario.units[0].colour = "red")));
    expect(result.ok && "colour" in result.value.scenario.units[0]!).toBe(false);
  });
});

describe("scenario checks", () => {
  it("accept the demo, with and without a grid, and an empty scenario", () => {
    expect(checkScenario(demoScenario(grid)).ok).toBe(true);
    expect(checkScenario(demoScenario(null)).ok).toBe(true);
    expect(checkScenario(blankScenario()).ok).toBe(true);
    expect(checkGrid(grid).ok).toBe(true);
  });
});

describe("scenario file names", () => {
  it("keep letters, digits and dashes", () => {
    expect(scenarioFileName("Raid on Heraklion: day 2")).toBe("raid-on-heraklion-day-2.whatifsim.json");
    expect(scenarioFileName("Opération Côte")).toBe("operation-cote.whatifsim.json");
    expect(scenarioFileName("   ")).toBe("scenario.whatifsim.json");
    expect(scenarioFileName("../../etc/passwd")).toBe("etcpasswd.whatifsim.json");
  });
});

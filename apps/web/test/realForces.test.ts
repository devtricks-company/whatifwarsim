import { describe, expect, it } from "vitest";
import { genericDataOnly, scenarioDataGeneric } from "../src/assumptions/list";
import { batchScenario, batchSeed, runOnce } from "../src/odds/batch";
import { templateUnit, UNIT_TEMPLATES, WEAPONS } from "../src/run/simRules";
import {
  boardingProblem,
  canField,
  COUNTRIES_WITH_DATA,
  COUNTRIES_WITHOUT_DATA,
  demoScenario,
  forceProblems,
  INVENTORIES,
  moreAvailable,
  newUnitName,
  ownedPlatforms,
  platformsInUse,
  SAMPLE_COUNTRIES,
  templateLabel,
  type Scenario,
} from "../src/scenario";

/** The demo's land and air forces, each unit swapped for its US (attacker) or Iranian (defender) counterpart. */
const SWAP: Record<string, Record<string, string>> = {
  attacker: {
    "generic-armor-company": "us-tank-company",
    "generic-recon-platoon": "us-cavalry-scout-platoon",
    "generic-mech-infantry-company": "us-mech-infantry-company",
    "generic-artillery-battery": "us-paladin-battery",
    "generic-fighter-flight": "us-f22-flight",
    "generic-strike-flight": "us-f15e-flight",
    "generic-transport-helicopter-flight": "us-blackhawk-company",
    "generic-air-assault-company": "us-infantry-company",
    "generic-attack-helicopter-flight": "us-apache-platoon",
  },
  defender: {
    "generic-tank-platoon": "irn-tank-platoon",
    "generic-mech-infantry-company": "irn-mech-company",
    "generic-sam-battery": "irn-khordad3-battery",
    "generic-fighter-flight": "irn-mig29-flight",
  },
};

function usVsIran(): Scenario {
  const demo = demoScenario(null);
  const swap = (side: string, template: string) => SWAP[side]![template] ?? template;
  return {
    ...demo,
    sides: { attacker: { ...demo.sides.attacker, country: "USA" }, defender: { ...demo.sides.defender, country: "IRN" } },
    units: demo.units.map((u) => ({
      ...u,
      template: swap(u.side, u.template),
      aboard: u.aboard.map((a) => ({ ...a, template: swap(u.side, a.template) })),
    })),
  };
}

describe("real countries' forces", () => {
  it("bundles the made-up sample countries first, then the United States and Iran from public sources", () => {
    expect(INVENTORIES.map((i) => [i.country, i.generic === true])).toEqual([
      ["XSA", true],
      ["XSB", true],
      ["USA", false],
      ["IRN", false],
    ]);
    expect(SAMPLE_COUNTRIES.map((c) => c.code)).toEqual(["XSA", "XSB"]);
    expect(COUNTRIES_WITH_DATA.map((c) => c.name)).toEqual(["Iran", "United States"]);
    const without = new Set(COUNTRIES_WITHOUT_DATA.map((c) => c.code));
    expect(without.has("USA") || without.has("IRN")).toBe(false);
    expect(without.has("GRC")).toBe(true);
  });

  it("fields support public counts leave out in any number, and only units whose every platform the country owns", () => {
    const us = ownedPlatforms("USA")!;
    const iran = ownedPlatforms("IRN")!;
    expect(us.get("us-f22a")).toBe(184);
    expect(us.get("generic-supply-truck")).toBe(Number.POSITIVE_INFINITY);
    expect(moreAvailable("generic-supply-platoon", us, new Map([["generic-supply-truck", 1000]]))).toBe(Number.POSITIVE_INFINITY);
    expect(canField("us-tank-company", us)).toBe(true);
    expect(canField("generic-supply-depot", us)).toBe(true);
    expect(canField("generic-armor-company", us)).toBe(false);
    expect(canField("irn-tank-company", us)).toBe(false);
    // Iran's S-300s were reportedly all knocked out in 2024: none to field. Its own 3rd Khordad batteries remain.
    expect(canField("irn-s300-battalion", iran)).toBe(false);
    expect(moreAvailable("irn-s300-battalion", iran, new Map())).toBe(0);
    expect(canField("irn-khordad3-battery", iran)).toBe(true);
    // About three F-14s still fly: one pair, never two.
    expect(moreAvailable("irn-f14-pair", iran, new Map())).toBe(1);
    // A side with no country, or a country with no data, is not limited.
    expect(canField("irn-tank-company", null)).toBe(true);
  });

  it("makes a unit from every real template, each made of its own country's platforms", () => {
    const real = UNIT_TEMPLATES.filter((t) => t.countries !== undefined);
    expect(real.length).toBeGreaterThanOrEqual(26);
    for (const t of real) {
      expect(t.countries).toHaveLength(1);
      const owned = ownedPlatforms(t.countries![0]!)!;
      for (const c of t.composition) expect(owned.has(c.platformId), `${t.id}: ${c.platformId}`).toBe(true);
      const unit = templateUnit(t.id);
      if (unit.flight === null) expect(unit.maxSpeedKph, t.id).toBeGreaterThan(0);
      for (const e of unit.elements) {
        for (const w of e.weapons) {
          expect(WEAPONS[w.weapon], `${t.id}: ${w.weapon}`).toBeDefined();
          expect(w.load, `${t.id}: ${w.weapon}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it("lets transport helicopters lift the infantry they are meant to", () => {
    const { units } = usVsIran();
    const helos = units.find((u) => u.id === "a-helos")!;
    expect(boardingProblem({ ...helos, aboard: [] }, "us-infantry-company")).toBeNull();
    expect(boardingProblem({ ...helos, template: "irn-bell214-flight", side: "defender", aboard: [] }, "irn-infantry-platoon")).toBeNull();
  });

  it("plays a US against Iran run to its outcome, within both inventories, and says its data is not all generic", () => {
    const scenario = usVsIran();
    expect(forceProblems(scenario, null)).toEqual([]);
    expect(platformsInUse(scenario.units, "attacker").get("us-army-rifle-squad")).toBe(9 + 9);
    expect(scenarioDataGeneric(scenario)).toBe(false);
    expect(genericDataOnly(["us-m1a2-sepv3"], [null, null])).toBe(false);
    expect(genericDataOnly(["generic-mbt"], ["USA", null])).toBe(false);
    const run = runOnce(batchScenario(scenario, "planThenComputer"), null, 0, batchSeed(scenario.seed, 0));
    expect(run.outcome.time).toBeGreaterThan(0);
    expect(run.platforms["irn-t72s"]).toMatchObject({ domain: "land" });
    for (const side of ["attacker", "defender"] as const) {
      for (const n of Object.values(run.lost[side])) expect(Number.isFinite(n)).toBe(true);
    }
  });

  it("names new units of real templates without lowering their model names", () => {
    expect(templateLabel("generic-armor-company")).toBe("armoured company");
    expect(templateLabel("us-tank-company")).toBe("M1A2 SEPv3 tank company (US Army)");
    expect(newUnitName([], "attacker", "generic-sam-battery")).toBe("Attacker SAM battery 1");
    expect(newUnitName([], "attacker", "us-patriot-battery")).toBe("Attacker Patriot battery (US Army) 1");
    expect(newUnitName([], "defender", "generic-tank-platoon")).toBe("Defender tank platoon 1");
  });
});

import { beforeEach, describe, expect, it } from "vitest";
import { filterGroups } from "../src/assumptions/AssumptionsView";
import { allRows, assumptionsFor, unusedChanges } from "../src/assumptions/list";
import {
  assumptionProblem,
  baseValue,
  lockedReason,
  refKey,
  rulesFor,
  withAssumption,
  withAssumptions,
  type Assumption,
} from "../src/assumptions/overrides";
import { checkScenario } from "../src/library";
import { batchScenario, batchSeed, runOnce } from "../src/odds/batch";
import { BASE_RULES, DATA_RECORDS } from "../src/run/simRules";
import { buildWorld } from "../src/scenario/buildWorld";
import { demoScenario } from "../src/scenario";
import { scenarioOf, useScenarioStore } from "../src/state/scenarioStore";

const demo = () => demoScenario(null);
const tankGunPk: Assumption = { kind: "weapon", id: "generic-tank-gun", field: "pk", key: "heavy-armor", value: 0.9 };

describe("assumptions: the rules a scenario runs by", () => {
  it("are the bundled rules when the scenario changes nothing", () => {
    expect(rulesFor([])).toBe(BASE_RULES);
  });

  it("apply each changed number, leaving the data's records as they are", () => {
    const rules = rulesFor([
      tankGunPk,
      { kind: "platform", id: "generic-mbt", field: "maxSpeedKph", value: 40 },
      { kind: "mobility", id: "tracked", field: "terrainKph", key: "open", value: 12 },
      { kind: "supply", id: "standard", field: "resupplyRangeKm", value: 3 },
      { kind: "doctrine", id: "deliberate-attack", field: "engageRadiusKm", value: 5 },
    ]);
    expect(rules.sim.weapons["generic-tank-gun"]!.pk["heavy-armor"]).toBe(0.9);
    expect(BASE_RULES.sim.weapons["generic-tank-gun"]!.pk["heavy-armor"]).toBe(0.5);
    expect(rules.template("generic-tank-platoon").maxSpeedKph).toBe(40);
    expect(BASE_RULES.template("generic-tank-platoon").maxSpeedKph).toBe(60);
    expect(rules.sim.movement).not.toEqual(BASE_RULES.sim.movement);
    expect(rules.sim.supply.rangeM).toBe(3000);
    expect(rules.doctrine("attacker", "deliberate-attack").model.engageRadiusM).toBe(5000);
    expect(BASE_RULES.doctrine("attacker", "deliberate-attack").model.engageRadiusM).toBe(4000);
    expect(baseValue(tankGunPk)).toBe(0.5);
  });

  it("are built once for the same changes, in any order", () => {
    const a: Assumption = { kind: "combat", id: "standard", field: "breakpoint", value: 0.4 };
    expect(rulesFor([tankGunPk, a])).toBe(rulesFor([a, tankGunPk]));
  });

  it("refuse a number the data does not have", () => {
    expect(() => withAssumptions(DATA_RECORDS, [{ kind: "weapon", id: "no-such-gun", field: "pk", key: "infantry", value: 0.5 }])).toThrow(/no number/);
    expect(() => withAssumptions(DATA_RECORDS, [{ kind: "weapon", id: "generic-tank-gun", field: "name", value: 1 }])).toThrow(/no number/);
  });

  it("check a new value against the data's own schema, in plain words", () => {
    expect(assumptionProblem({ ...tankGunPk, value: 0.9 })).toBeNull();
    expect(assumptionProblem({ ...tankGunPk, value: 1.5 })).toBe("It must be at most 1.");
    expect(assumptionProblem({ ...tankGunPk, value: Number.NaN })).toBe("Enter a number.");
    expect(assumptionProblem({ kind: "weapon", id: "generic-tank-gun", field: "maxRangeKm", value: -2 })).toMatch(/^It must be (at least|more than) 0\.$/);
    expect(assumptionProblem({ kind: "platform", id: "generic-fighter", field: "cruiseSpeedKph", value: 2500 })).toBe(
      "Cruise speed (2,500 km/h) must be at most the top speed (2,000 km/h).",
    );
    expect(assumptionProblem({ kind: "doctrine", id: "deliberate-attack", field: "engageRadiusKm", value: 7 })).toBe(
      "Pursuit limit (6 km) must be at least the engagement radius (7 km).",
    );
    expect(assumptionProblem({ kind: "sensor", id: "nothing", field: "rangeKm", value: 3 })).toMatch(/no number/);
  });

  it("keep the numbers the Editor checks loads with, and a fixed site's top speed, as the data has them", () => {
    expect(lockedReason({ kind: "platform", id: "generic-mbt", field: "weightT" })).toMatch(/Editor/);
    expect(lockedReason({ kind: "platform", id: "generic-transport-helicopter", field: "liftCapacityT" })).toMatch(/Editor/);
    expect(lockedReason({ kind: "platform", id: "generic-supply-depot", field: "maxSpeedKph" })).toMatch(/fixed site/);
    expect(lockedReason({ kind: "platform", id: "generic-mbt", field: "maxSpeedKph" })).toBeNull();
    expect(assumptionProblem({ kind: "platform", id: "generic-mbt", field: "weightT", value: 30 })).toMatch(/Editor/);
  });

  it("replace a change to the same number, and drop one back at the data's value", () => {
    let list = withAssumption([], tankGunPk);
    list = withAssumption(list, { ...tankGunPk, value: 0.7 });
    expect(list).toEqual([{ ...tankGunPk, value: 0.7 }]);
    expect(withAssumption(list, { ...tankGunPk, value: 0.5 })).toEqual([]);
    expect(refKey(tankGunPk)).toBe("weapon/generic-tank-gun/pk/heavy-armor");
  });
});

describe("assumptions: runs", () => {
  it("build units and the computer's doctrines from the scenario's rules", () => {
    const scenario = demo();
    const rules = rulesFor([{ kind: "platform", id: "generic-mbt", field: "maxSpeedKph", value: 30 }]);
    const world = buildWorld(scenario, { grid: null, ...rules.sim }, rules);
    const tanks = scenario.units.find((u) => u.template === "generic-armor-company")!;
    expect(world.units.find((u) => u.id === tanks.id)!.maxSpeedKph).toBe(30);
    expect(buildWorld(scenario, { grid: null, ...BASE_RULES.sim }).units.find((u) => u.id === tanks.id)!.maxSpeedKph).toBe(60);
  });

  it("play the odds with the scenario's changed numbers", () => {
    const base = batchScenario(demo(), "planThenComputer");
    const seed = batchSeed(base.seed, 1);
    const changed = {
      ...base,
      assumptions: [
        { kind: "combat", id: "standard", field: "directFireShare", value: 0.001 },
        { kind: "combat", id: "standard", field: "indirectFireShare", value: 0.001 },
      ] satisfies Assumption[],
    };
    const a = runOnce(base, null, 1, seed);
    const b = runOnce(changed, null, 1, seed);
    const lost = (r: typeof a) => Object.values(r.lost.attacker).reduce((x, y) => x + y, 0) + Object.values(r.lost.defender).reduce((x, y) => x + y, 0);
    expect(lost(b)).toBeLessThan(lost(a));
    expect(runOnce(changed, null, 1, seed)).toEqual(b);
  });
});

describe("assumptions: the list", () => {
  it("covers every platform in the scenario's units and aboard them, with their weapons, sensors and march rates", () => {
    const groups = assumptionsFor(demo());
    const ids = (g: string) => groups.find((x) => x.id === g)?.records.map((r) => r.id) ?? [];
    expect(ids("platforms")).toEqual(expect.arrayContaining(["generic-mbt", "generic-ifv", "generic-infantry-squad", "generic-fighter", "generic-transport-helicopter"]));
    expect(ids("weapons")).toEqual(expect.arrayContaining(["generic-tank-gun", "generic-atgm", "generic-sam"]));
    expect(ids("sensors")).toContain("generic-vehicle-optics");
    expect(ids("mobility")).toEqual(expect.arrayContaining(["tracked", "wheeled", "foot"]));
    expect(ids("detection")).toEqual(["standard"]);
    expect(ids("air")).toEqual(["standard"]);
    expect(groups.some((g) => g.id === "naval")).toBe(false);
    expect(ids("doctrines").sort()).toEqual(["deliberate-attack", "positional-defence"]);
    const doctrines = groups.find((g) => g.id === "doctrines")!.records;
    expect(doctrines.find((d) => d.id === "deliberate-attack")!.usedBy).toEqual(["Attacker, if handed to the computer"]);
    expect(groups.find((g) => g.id === "platforms")!.records.find((r) => r.id === "generic-mbt")!.usedBy).toContain("Generic tank platoon");
  });

  it("gives each number its label, unit, value, confidence and whether it is fixed", () => {
    const rows = allRows(assumptionsFor(demo()));
    expect(new Set(rows.map((r) => r.key)).size).toBe(rows.length);
    expect(rows.find((r) => r.key === "weapon/generic-tank-gun/pk/heavy-armor")).toMatchObject({
      label: "Kill chance per shot: heavy armour",
      unit: "",
      base: 0.5,
      value: 0.5,
      changed: false,
      confidence: "unverified",
      locked: null,
    });
    expect(rows.find((r) => r.key === "mobility/tracked/terrainKph/forest")).toMatchObject({ label: "Off road: forest", unit: "km/h" });
    expect(rows.find((r) => r.key === "platform/generic-mbt/weightT")!.locked).toMatch(/Editor/);
    expect(rows.every((r) => !/[a-z][A-Z]/.test(r.label))).toBe(true);
  });

  it("shows the scenario's changes, and keeps a change for forces no longer there apart", () => {
    const scenario = { ...demo(), assumptions: [tankGunPk, { kind: "weapon", id: "generic-howitzer", field: "maxRangeKm", value: 30 } satisfies Assumption] };
    let groups = assumptionsFor(scenario);
    expect(allRows(groups).filter((r) => r.changed).map((r) => [r.key, r.base, r.value])).toEqual(
      expect.arrayContaining([
        ["weapon/generic-tank-gun/pk/heavy-armor", 0.5, 0.9],
        ["weapon/generic-howitzer/maxRangeKm", 24, 30],
      ]),
    );
    expect(unusedChanges(scenario, groups)).toEqual([]);
    const noGuns = { ...scenario, units: scenario.units.filter((u) => u.template !== "generic-artillery-battery") };
    groups = assumptionsFor(noGuns);
    expect(unusedChanges(noGuns, groups).map(refKey)).toEqual(["weapon/generic-howitzer/maxRangeKm"]);
  });

  it("filters by words, confidence and changes", () => {
    const groups = assumptionsFor({ ...demo(), assumptions: [tankGunPk] });
    const keys = (f: Parameters<typeof filterGroups>[1]) => allRows(filterGroups(groups, f)).map((r) => r.key);
    expect(keys({ query: "", confidence: "all", changedOnly: true })).toEqual(["weapon/generic-tank-gun/pk/heavy-armor"]);
    const tank = keys({ query: "tank gun", confidence: "all", changedOnly: false });
    expect(tank.length).toBeGreaterThan(4);
    expect(tank.every((k) => k.startsWith("weapon/generic-tank-gun/"))).toBe(true);
    expect(keys({ query: "kill chance", confidence: "all", changedOnly: false }).every((k) => k.includes("/pk") || k.includes("pkAtMaxRange") || k.includes("coverFactor") || k.includes("movingFireFactor"))).toBe(true);
    expect(keys({ query: "", confidence: "high", changedOnly: false })).toEqual([]);
  });
});

describe("assumptions: the scenario", () => {
  beforeEach(() => useScenarioStore.getState().loadScenario(demo(), null, "demo"));

  it("keeps its changes in the store, and in the scenario a run is built from", () => {
    const store = useScenarioStore.getState;
    store().setAssumption(tankGunPk);
    store().setAssumption({ kind: "combat", id: "standard", field: "breakpoint", value: 0.4 });
    expect(scenarioOf(store()).assumptions).toHaveLength(2);
    store().setAssumption({ ...tankGunPk, value: 0.5 });
    expect(store().assumptions.map(refKey)).toEqual(["combat/standard/breakpoint"]);
    store().resetAssumption();
    expect(store().assumptions).toEqual([]);
    store().loadScenario({ ...demo(), assumptions: [tankGunPk] }, null);
    expect(store().assumptions).toEqual([tankGunPk]);
    store().resetAssumption(tankGunPk);
    expect(store().assumptions).toEqual([]);
  });

  it("are saved with it; a scenario saved before them has none; one the data refuses is refused", () => {
    const { assumptions: _, ...old } = demo();
    const read = checkScenario(JSON.parse(JSON.stringify(old)));
    expect(read.ok && read.value.assumptions).toEqual([]);
    const withChange = checkScenario(JSON.parse(JSON.stringify({ ...demo(), assumptions: [tankGunPk] })));
    expect(withChange.ok && withChange.value.assumptions).toEqual([tankGunPk]);
    const bad = checkScenario(JSON.parse(JSON.stringify({ ...demo(), assumptions: [{ ...tankGunPk, value: 2 }] })));
    expect(!bad.ok && bad.error).toMatch(/Kill chance per shot: heavy armour.*at most 1/);
    const twice = checkScenario(JSON.parse(JSON.stringify({ ...demo(), assumptions: [tankGunPk, tankGunPk] })));
    expect(!twice.ok && twice.error).toMatch(/twice/);
    const unknown = checkScenario(JSON.parse(JSON.stringify({ ...demo(), assumptions: [{ ...tankGunPk, kind: "spell" }] })));
    expect(unknown.ok).toBe(false);
  });
});

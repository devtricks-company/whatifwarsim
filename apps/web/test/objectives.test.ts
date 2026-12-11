import { SYSTEMS, step, type SimEvent } from "@whatifsim/sim";
import { beforeEach, describe, expect, it } from "vitest";
import { describeEvent } from "../src/run/describeEvent";
import { duration, holderText, objectiveLabel, outcomeText, victoryProgress } from "../src/run/objectives";
import { SIM_RULES } from "../src/run/simRules";
import {
  buildWorld,
  DEFAULT_VICTORY,
  demoScenario,
  forceProblems,
  newObjectiveName,
  objectiveSpot,
  victoryRules,
  withNewObjective,
  withNewUnit,
  withObjectiveMoved,
  withObjectiveRadius,
  withObjectiveRemoved,
} from "../src/scenario";
import { scenarioOf, useScenarioStore } from "../src/state/scenarioStore";
import { cell, coastalGrid } from "./fixtures";

describe("objectives", () => {
  const grid = coastalGrid();

  it("go on the land next to where the water was clicked, but not out at sea", () => {
    expect(objectiveSpot(cell(20, 3), grid)).toEqual({ ok: true, position: cell(20, 4) });
    expect(objectiveSpot(cell(20, 0), grid)).toEqual({ ok: false, reason: "Objectives go on land: click on land." });
  });

  it("are named by letter, taking the first free name, and edited by id", () => {
    let objectives = withNewObjective(withNewObjective([], cell(10, 6)), cell(20, 6));
    expect(objectives.map((o) => [o.id, o.name, o.radiusKm])).toEqual([
      ["obj-1", "Objective A", 2],
      ["obj-2", "Objective B", 2],
    ]);
    objectives = withObjectiveRemoved(objectives, "obj-1");
    objectives = withNewObjective(objectives, cell(30, 6));
    expect(objectives.map((o) => [o.id, o.name])).toEqual([
      ["obj-2", "Objective B"],
      ["obj-1", "Objective A"],
    ]);
    objectives = withObjectiveRadius(withObjectiveMoved(objectives, "obj-2", cell(12, 7)), "obj-2", 5);
    expect(objectives[0]).toMatchObject({ position: cell(12, 7), radiusKm: 5 });
    const lettered = Array.from({ length: 26 }, (_, i) => ({ id: `o${i}`, name: `Objective ${String.fromCharCode(65 + i)}`, position: cell(10, 6), radiusKm: 1 }));
    expect(newObjectiveName(lettered)).toBe("Objective 27");
  });

  it("decide a run only when there are any, the attacker needing at most as many as there are", () => {
    expect(victoryRules(DEFAULT_VICTORY, 0)).toBeNull();
    expect(victoryRules(DEFAULT_VICTORY, 3)).toEqual({ needed: 3, holdFor: 1800, timeLimit: 86400 });
    expect(victoryRules({ ...DEFAULT_VICTORY, needed: 2 }, 3)?.needed).toBe(2);
    expect(victoryRules({ ...DEFAULT_VICTORY, needed: 5 }, 3)?.needed).toBe(3);
  });

  it("in the demo stand on the ground the defender's infantry and armour hold", () => {
    const s = demoScenario(grid);
    const at = (id: string) => s.units.find((u) => u.id === id)!.position;
    expect(s.objectives.map((o) => [o.name, o.position, o.radiusKm])).toEqual([
      ["Objective A", at("d-infantry"), 2],
      ["Objective B", at("d-armour"), 2],
    ]);
    expect(s.victory).toEqual(DEFAULT_VICTORY);
  });
});

describe("problems with objectives", () => {
  const grid = coastalGrid();
  const s = demoScenario(grid);

  it("flag one in the water or outside the theater", () => {
    const objectives = [
      { ...s.objectives[0]!, position: cell(20, 1) },
      { ...s.objectives[1]!, position: { lon: 30, lat: 35.2 } },
    ];
    expect(forceProblems({ ...s, objectives }, grid).map((p) => [p.objective, p.message])).toEqual([
      ["obj-1", "Objective A lies in the water."],
      ["obj-2", "Objective B lies outside the theater."],
    ]);
  });

  it("flag the attacker needing more objectives than there are", () => {
    expect(forceProblems({ ...s, victory: { ...s.victory, needed: 3 } }, grid).map((p) => p.message)).toEqual([
      "The attacker is to hold 3 objectives, but there are only 2.",
    ]);
    expect(forceProblems({ ...s, objectives: [], victory: { ...s.victory, needed: 3 } }, grid)).toEqual([]);
  });
});

describe("a run with objectives", () => {
  const ctx = { grid: null, ...SIM_RULES };

  it("builds them into the world with the victory rules, and none without", () => {
    const s = demoScenario(null);
    const world = buildWorld(s, ctx);
    expect(world.objectives.map((o) => [o.id, o.name, o.radiusM, o.holder, o.contested])).toEqual([
      ["obj-1", "Objective A", 2000, "defender", false],
      ["obj-2", "Objective B", 2000, "defender", false],
    ]);
    expect(world.victory).toEqual({ rules: { needed: 2, holdFor: 1800, timeLimit: 86400 }, holdingSince: null, outcome: null });
    expect(buildWorld({ ...s, objectives: [] }, ctx).victory).toBeNull();
  });

  it("is won by the attacker holding them, or by the defender at the time limit", () => {
    const s = demoScenario(null);
    const target = s.objectives[0]!.position;
    const units = withNewUnit([], "attacker", "generic-tank-platoon", target);
    const won = buildWorld({ ...s, units, objectives: [s.objectives[0]!], victory: { needed: "all", holdFor: 600, timeLimit: 3600 } }, ctx);
    while (won.time <= 600) step(won, SYSTEMS, ctx);
    expect(won.victory!.outcome).toEqual({ winner: "attacker", time: 600, reason: "held" });

    const held = buildWorld({ ...s, units: [], victory: { needed: 1, holdFor: 600, timeLimit: 1200 } }, ctx);
    while (held.time <= 1200) step(held, SYSTEMS, ctx);
    expect(held.victory!.outcome).toEqual({ winner: "defender", time: 1200, reason: "timeLimit" });
  });
});

describe("objectives in words", () => {
  const rules = { needed: 2, holdFor: 1800, timeLimit: 86400 };

  it("say who holds each", () => {
    expect(holderText({ holder: "attacker", contested: false })).toBe("held by the attacker");
    expect(holderText({ holder: "defender", contested: true })).toBe("contested (held by the defender)");
    expect(objectiveLabel({ name: "Objective A", holder: "defender", contested: false })).toBe("Objective A\nheld by the defender");
  });

  it("say how the run was decided", () => {
    expect(outcomeText({ winner: "attacker", time: 9000, reason: "held" }, rules)).toBe(
      "The attacker wins at H+2:30: it held the 2 objectives it needed for 30 min.",
    );
    expect(outcomeText({ winner: "defender", time: 86400, reason: "timeLimit" }, rules)).toBe("The defender wins at H+24:00: it held out until the time limit.");
  });

  it("say where the attacker stands, and how long is left", () => {
    const victory = { rules, holdingSince: null, outcome: null };
    expect(victoryProgress(victory, [{ holder: "attacker" }, { holder: "defender" }], 3600)).toBe(
      "The attacker holds 1 of the 2 objectives it needs. Time limit: H+24:00 (23 h left).",
    );
    expect(victoryProgress({ ...victory, holdingSince: 3600 }, [{ holder: "attacker" }, { holder: "attacker" }], 4500)).toBe(
      "The attacker holds the 2 objectives it needs: it wins if it keeps them 15 min more. Time limit: H+24:00 (22 h 45 min left).",
    );
    expect([duration(0), duration(2700), duration(7200), duration(5400)]).toEqual(["0 min", "45 min", "2 h", "1 h 30 min"]);
  });

  it("describe them changing hands and the outcome in the log", () => {
    const ev = (type: string, payload: Record<string, unknown>): SimEvent => ({ tick: 1, time: 10, type, payload });
    const name = (id: unknown) => `Unit ${String(id)}`;
    expect(describeEvent(ev("objectiveTaken", { objective: "obj-1", name: "Objective A", side: "attacker", from: "defender" }), name)).toBe(
      "The attacker takes Objective A from the defender",
    );
    expect(describeEvent(ev("objectiveContested", { objective: "obj-1", name: "Objective A" }), name)).toBe(
      "Objective A is contested: both sides have units in it",
    );
    expect(describeEvent(ev("outcome", { winner: "defender", reason: "timeLimit", held: 0 }), name)).toBe(
      "The defender wins: it held out until the time limit",
    );
  });
});

const initial = useScenarioStore.getState();

describe("scenario store: objectives", () => {
  beforeEach(() => useScenarioStore.setState(initial, true));
  const store = () => useScenarioStore.getState();

  it("starts with the demo's objectives and the default victory rules", () => {
    expect(store().objectives.map((o) => o.name)).toEqual(["Objective A", "Objective B"]);
    expect(scenarioOf(store())).toMatchObject({ objectives: store().objectives, victory: DEFAULT_VICTORY });
  });

  it("adds, moves, resizes and removes them inside the theater", () => {
    store().startPlacing({ kind: "newObjective" });
    store().placeAt({ lon: 30, lat: 35.2 });
    expect(store().forcesNotice).toBe("Place it inside the theater.");
    store().placeAt({ lon: 24.9, lat: 35.2 });
    expect(store().objectives.at(-1)).toEqual({ id: "obj-3", name: "Objective C", position: { lon: 24.9, lat: 35.2 }, radiusKm: 2 });
    expect(store()).toMatchObject({ placing: null, forcesNotice: null, forcesFrom: "custom" });

    store().startPlacing({ kind: "moveObjective", objective: "obj-3" });
    store().placeAt({ lon: 25, lat: 35.25 });
    store().setObjectiveRadius("obj-3", 5);
    expect(store().objectives.at(-1)).toMatchObject({ position: { lon: 25, lat: 35.25 }, radiusKm: 5 });

    store().startPlacing({ kind: "moveObjective", objective: "obj-3" });
    store().removeObjective("obj-3");
    expect(store().objectives.map((o) => o.id)).toEqual(["obj-1", "obj-2"]);
    expect(store().placing).toBeNull();
  });

  it("sets the victory rules, keeps them and the objectives when units are cleared, and resets them with the demo", () => {
    store().setVictory({ needed: 1, holdFor: 600 });
    store().clearForces();
    expect(store().victory).toEqual({ ...DEFAULT_VICTORY, needed: 1, holdFor: 600 });
    expect(store().objectives).toHaveLength(2);
    store().removeObjective("obj-1");
    store().resetToDemoForces();
    expect(store().objectives.map((o) => o.id)).toEqual(["obj-1", "obj-2"]);
  });
});

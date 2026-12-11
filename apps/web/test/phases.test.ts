import { SYSTEMS, step, type SimEvent } from "@whatifsim/sim";
import { beforeEach, describe, expect, it } from "vitest";
import { deriveTheater } from "../src/editor/targetArea";
import { plannedOrder, troopsAboard, type PlanClick } from "../src/planner/plannedOrder";
import { describeEvent } from "../src/run/describeEvent";
import { eventInView } from "../src/run/fogView";
import { SIM_RULES } from "../src/run/simRules";
import {
  buildWorld,
  DEFAULT_DEMO_AREA,
  demoScenario,
  plannedLegs,
  planProblems,
  prunePhases,
  startText,
  withNewPhase,
  withNewUnit,
  withPhaseRemoved,
  withPhaseStart,
  withTaskOrders,
  withTaskRemoved,
  withUnitRemoved,
  type Scenario,
  type ScenarioPhase,
} from "../src/scenario";
import { OPENING } from "../src/state/plannerStore";
import { scenarioOf, useScenarioStore } from "../src/state/scenarioStore";
import { cell, coastalGrid } from "./fixtures";

const THEATER = deriveTheater(DEFAULT_DEMO_AREA, 50).theater;
const p = (lon: number, lat: number) => ({ lon, lat });

describe("phases", () => {
  it("are added at the end of a side's plan: the first at H+1:00, the next when the one before ends", () => {
    let phases = withNewPhase([], "attacker");
    phases = withNewPhase(phases, "defender");
    phases = withNewPhase(phases, "attacker");
    expect(phases.map((x) => [x.id, x.side, x.name, x.start])).toEqual([
      ["a-phase-1", "attacker", "Phase 1", { kind: "at", at: 3600 }],
      ["d-phase-1", "defender", "Phase 1", { kind: "at", at: 3600 }],
      ["a-phase-2", "attacker", "Phase 2", { kind: "phase", phase: "a-phase-1", when: "ends", delay: 0 }],
    ]);
  });

  it("hand their start to the phases that follow them when removed", () => {
    let phases = withNewPhase(withNewPhase(withNewPhase([], "attacker"), "attacker"), "attacker");
    phases = withPhaseStart(phases, "a-phase-1", { kind: "at", at: 7200 });
    phases = withPhaseRemoved(phases, "a-phase-1");
    expect(phases.map((x) => [x.id, x.start])).toEqual([
      ["a-phase-2", { kind: "at", at: 7200 }],
      ["a-phase-3", { kind: "phase", phase: "a-phase-2", when: "ends", delay: 0 }],
    ]);
  });

  it("hold one task per unit, set and removed by unit", () => {
    let phases = withNewPhase([], "attacker");
    phases = withTaskOrders(phases, "a-phase-1", "a-armour", [{ kind: "move", to: p(25, 35.2) }]);
    phases = withTaskOrders(phases, "a-phase-1", "a-armour", []);
    phases = withTaskOrders(phases, "a-phase-1", "a-recon", [{ kind: "move", to: p(25.1, 35.2) }]);
    expect(phases[0]!.tasks.map((t) => [t.unit, t.orders.length])).toEqual([
      ["a-armour", 0],
      ["a-recon", 1],
    ]);
    expect(withTaskRemoved(phases, "a-phase-1", "a-armour")[0]!.tasks.map((t) => t.unit)).toEqual(["a-recon"]);
  });

  it("drop the orders of units that are gone, and orders that name them", () => {
    const s = demoScenario(null);
    let phases = withTaskOrders(withNewPhase([], "attacker"), "a-phase-1", "a-recon", [{ kind: "move", to: p(25, 35.2) }]);
    phases = withTaskOrders(phases, "a-phase-1", "a-helos", [
      { kind: "pickup", troops: "a-recon" },
      { kind: "land", to: p(25, 35.2) },
    ]);
    expect(prunePhases(phases, s.units)).toBe(phases);
    const pruned = prunePhases(phases, withUnitRemoved(s.units, "a-recon"));
    expect(pruned[0]!.tasks).toEqual([{ unit: "a-helos", orders: [{ kind: "land", to: p(25, 35.2) }] }]);
  });

  it("say when they start", () => {
    const s = demoScenario(null);
    const phases = s.phases;
    expect(startText({ kind: "at", at: 0 }, phases, s.objectives)).toBe("at H-hour");
    expect(startText({ kind: "at", at: 5400 }, phases, s.objectives)).toBe("at H+1:30");
    expect(startText(phases[1]!.start, phases, s.objectives)).toBe("when Air assault ends");
    expect(startText({ kind: "phase", phase: "a-phase-1", when: "starts", delay: 1800 }, phases, s.objectives)).toBe("30 min after Air assault starts");
    expect(startText(phases[0]!.start, phases, s.objectives)).toBe("when the attacker holds Objective A");
    expect(startText({ kind: "objectiveTaken", objective: "gone", delay: 900 }, phases, s.objectives)).toBe("15 min after the attacker holds a removed objective");
  });

  it("flag a phase following one not before it, waiting for a removed objective, or ordering another side's unit", () => {
    const s = demoScenario(null);
    const phases: ScenarioPhase[] = [
      { id: "a-phase-1", side: "attacker", name: "One", start: { kind: "phase", phase: "a-phase-2", when: "ends", delay: 0 }, tasks: [] },
      { id: "a-phase-2", side: "attacker", name: "Two", start: { kind: "objectiveTaken", objective: "obj-9", delay: 0 }, tasks: [{ unit: "d-armour", orders: [] }] },
    ];
    expect(planProblems({ ...s, phases }).map((x) => x.message)).toEqual([
      "One follows a phase that is not before it in the plan: choose when it starts.",
      "Two waits for an objective that no longer exists: choose when it starts.",
      "Two gives orders to a unit that is not the attacker's.",
    ]);
    expect(planProblems(s)).toEqual([]);
  });

  it("draw each unit's plan from where its earlier orders leave it", () => {
    const s = demoScenario(null);
    const legs = plannedLegs(s);
    const recon = legs.filter((l) => l.unit === "a-recon");
    const reconUnit = s.units.find((u) => u.id === "a-recon")!;
    expect(recon.map((l) => l.phase)).toEqual(["opening", "a-phase-2"]);
    expect(recon[0]!.from).toEqual(reconUnit.position);
    expect(recon[1]!.from).toEqual(recon[0]!.to);
    expect(recon[1]!.to).toEqual(s.objectives[1]!.position);
    const helos = legs.filter((l) => l.unit === "a-helos");
    expect(helos.map((l) => [l.phase, l.kind])).toEqual([["a-phase-1", "land"]]);
  });
});

describe("the demo's plan", () => {
  const ctx = { grid: null, ...SIM_RULES };

  it("sends the air assault to Objective B once the attacker holds Objective A, then pushes the recon on", () => {
    const s = demoScenario(null);
    expect(s.phases.map((x) => [x.id, x.name, x.tasks.map((t) => t.unit)])).toEqual([
      ["a-phase-1", "Air assault", ["a-helos"]],
      ["a-phase-2", "Push on", ["a-recon"]],
    ]);
    const world = buildWorld(s, ctx);
    expect(world.phases.map((x) => [x.id, x.startedAt])).toEqual([
      ["a-phase-1", null],
      ["a-phase-2", null],
    ]);
    while (world.time < 4 * 3600 && world.phases[1]!.startedAt === null) step(world, SYSTEMS, ctx);
    // The tick after the attacker takes Objective A, the helicopters are sent; once their orders are over (landed, or
    // turned back: the defender's fighters and SAM battery cover Objective B), the recon pushes on.
    const taken = world.events.find((e) => e.type === "objectiveTaken" && e.payload?.objective === "obj-1")!;
    expect(world.phases[0]!.startedAt).toBe(taken.time + world.tickSeconds);
    const sent = world.events.find((e) => e.type === "command" && e.payload?.phase === "a-phase-1")!;
    expect(sent).toMatchObject({ time: taken.time + world.tickSeconds, payload: { command: { unit: "a-helos", orders: [{ kind: "land", to: s.objectives[1]!.position }] } } });
    expect(world.phases[1]!.startedAt).toBe(world.phases[0]!.endedAt);
    expect(world.events.some((e) => e.type === "command" && e.payload?.phase === "a-phase-2")).toBe(true);
  });
});

describe("orders planned with a click", () => {
  const grid = coastalGrid();
  const base = demoScenario(null);
  // A landing ship and a minelayer, for the attacker, off the coast.
  const units = withNewUnit(withNewUnit(base.units, "attacker", "generic-amphibious-group", cell(20, 2)), "attacker", "generic-minelayer", cell(22, 2));
  const scenario: Pick<Scenario, "units" | "phases"> = { units, phases: withNewPhase(base.phases, "attacker") };
  const click = (unit: string, more: Partial<PlanClick>): PlanClick => ({ phase: OPENING, unit, clicked: [], point: null, append: false, layMines: false, ...more });
  const plan = (c: PlanClick, g = grid) => plannedOrder(scenario, c, THEATER, g);

  it("move land units to points on land inside the theater", () => {
    expect(plan(click("a-armour", { point: cell(20, 6) }))).toEqual({ ok: true, orders: [{ kind: "move", to: cell(20, 6) }] });
    expect(plan(click("a-armour", { point: cell(20, 0) }))).toMatchObject({ ok: false, notice: expect.stringContaining("Land units go on land") });
    expect(plan(click("a-armour", { point: p(30, 35.2) }))).toMatchObject({ ok: false, notice: expect.stringContaining("outside the theater") });
  });

  it("add a stop with Shift, after the unit's orders in that phase", () => {
    const armour = units.find((u) => u.id === "a-armour")!;
    expect(plan(click("a-armour", { point: cell(21, 6), append: true }))).toEqual({ ok: true, orders: [...armour.orders, { kind: "move", to: cell(21, 6) }] });
  });

  it("send a unit to where an enemy stands, as there are no planned attacks", () => {
    const enemy = units.find((u) => u.id === "d-armour")!;
    const result = plan(click("a-armour", { clicked: ["d-armour"], point: cell(20, 6) }));
    expect(result).toMatchObject({ ok: true, orders: [{ kind: "move", to: enemy.position }], notice: expect.stringContaining("Attacks cannot be planned") });
    expect(plan(click("a-fighters", { clicked: ["d-armour"] }))).toMatchObject({ ok: true, orders: [{ kind: "patrol", to: enemy.position }] });
  });

  it("embark land units on a landing ship of their side, and have helicopters pick troops up", () => {
    expect(plan(click("a-armour", { clicked: ["a-1"] }))).toEqual({ ok: true, orders: [{ kind: "embark", ship: "a-1" }] });
    expect(plan(click("a-armour", { clicked: ["a-helos"] }))).toMatchObject({ ok: false, notice: expect.stringContaining("Helicopters come for their troops") });
    expect(plan(click("a-helos", { clicked: ["a-recon"] }))).toEqual({ ok: true, orders: [{ kind: "pickup", troops: "a-recon" }] });
  });

  it("land helicopters' troops while they have some aboard, and patrol after", () => {
    expect(troopsAboard(scenario, "a-helos", OPENING, false)).toBe(true);
    expect(plan(click("a-helos", { point: cell(20, 6) }))).toEqual({ ok: true, orders: [{ kind: "land", to: cell(20, 6) }] });
    // The demo's Air assault lands them; the phase after it has none aboard.
    expect(troopsAboard(scenario, "a-helos", "a-phase-3", false)).toBe(false);
    expect(plan(click("a-helos", { phase: "a-phase-3", point: cell(20, 6) }))).toEqual({ ok: true, orders: [{ kind: "patrol", to: cell(20, 6) }] });
    // At sea a flight patrols.
    expect(plan(click("a-helos", { point: cell(20, 0) }))).toEqual({ ok: true, orders: [{ kind: "patrol", to: cell(20, 0) }] });
  });

  it("lay mines only with a ship that has mines aboard", () => {
    expect(plan(click("a-2", { point: cell(24, 2), layMines: true }))).toEqual({ ok: true, orders: [{ kind: "layMines", to: cell(24, 2) }] });
    expect(plan(click("a-1", { point: cell(24, 2), layMines: true }))).toMatchObject({ ok: false, notice: expect.stringContaining("only for a ship with mines aboard") });
  });

  it("give fixed installations no orders, and units aboard none before they land", () => {
    expect(plan(click("a-depot", { point: cell(20, 6) }))).toMatchObject({ ok: false, notice: expect.stringContaining("fixed installation") });
    expect(plan(click("a-air-assault", { point: cell(20, 6) }))).toMatchObject({ ok: false, notice: expect.stringContaining("starts aboard") });
    expect(plan(click("a-air-assault", { phase: "a-phase-3", point: cell(20, 6) }))).toEqual({ ok: true, orders: [{ kind: "move", to: cell(20, 6) }] });
  });
});

describe("phases in a run", () => {
  const ev = (type: string, payload: Record<string, unknown>): SimEvent => ({ tick: 1, time: 10, type, payload });

  it("are logged as they start and end, and seen only by their side", () => {
    const started = ev("phaseStarted", { phase: "a-phase-1", name: "Air assault", side: "attacker" });
    expect(describeEvent(started, String)).toBe("Air assault begins (attacker)");
    expect(describeEvent(ev("phaseEnded", { phase: "a-phase-1", name: "Air assault", side: "attacker" }), String)).toBe(
      "Air assault is over: its units have no orders from it left (attacker)",
    );
    const sideOf = () => undefined;
    expect(eventInView(started, "attacker", sideOf)).toBe(true);
    expect(eventInView(started, "defender", sideOf)).toBe(false);
  });
});

const initial = useScenarioStore.getState();

describe("scenario store: plans", () => {
  beforeEach(() => useScenarioStore.setState(initial, true));
  const store = () => useScenarioStore.getState();

  it("starts with the demo's plan, and keeps it in the scenario", () => {
    expect(store().phases.map((x) => x.name)).toEqual(["Air assault", "Push on"]);
    expect(scenarioOf(store()).phases).toBe(store().phases);
  });

  it("adds phases and sets orders in them, or a unit's opening orders", () => {
    const id = store().addPhase("defender");
    expect(id).toBe("d-phase-1");
    store().setPlanOrders(id, "d-armour", [{ kind: "move", to: p(25, 35.2) }]);
    store().setPlanOrders(OPENING, "d-infantry", [{ kind: "move", to: p(25.1, 35.2) }]);
    expect(store().phases.at(-1)!.tasks).toEqual([{ unit: "d-armour", orders: [{ kind: "move", to: p(25, 35.2) }] }]);
    expect(store().units.find((u) => u.id === "d-infantry")!.orders).toHaveLength(1);
    expect(store().forcesFrom).toBe("custom");
    store().removeFromPhase(id, "d-armour");
    store().removeFromPhase(OPENING, "d-infantry");
    expect(store().phases.at(-1)!.tasks).toEqual([]);
    expect(store().units.find((u) => u.id === "d-infantry")!.orders).toEqual([]);
  });

  it("drops a removed unit's orders from the plans, and every unit's when the forces are cleared", () => {
    store().removeUnit("a-recon");
    expect(store().phases[1]!.tasks).toEqual([]);
    store().removeAirbase("a-airbase");
    expect(store().phases[0]!.tasks).toEqual([]);
    store().resetToDemoForces();
    store().clearForces();
    expect(store().phases.flatMap((x) => x.tasks)).toEqual([]);
  });
});

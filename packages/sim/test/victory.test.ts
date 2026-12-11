import { describe, expect, it } from "vitest";
import { applyCommand, createWorld, holdsGround, step, SYSTEMS, victory, type ObjectiveSpec, type UnitSpec, type VictoryRules, type WorldState } from "../src";
import { airUnit, ctxWith, fighters, frigates, km, landUnit, live, shipUnit, tanks } from "./helpers";

const ctx = ctxWith(null);
/** 1 km across, centred 2 km east of the origin. */
const OBJ: ObjectiveSpec = { id: "o1", name: "Hill", position: km(2), radiusM: 500 };
const RULES: VictoryRules = { needed: 1, holdFor: 600, timeLimit: 7200 };
const tank = (id: string, x: number, extra: Partial<UnitSpec> = {}) => landUnit(id, km(x), { elements: [tanks(1)], ...extra });
const eventsOf = (w: WorldState, type: string): Record<string, unknown>[] =>
  w.events.filter((e) => e.type === type).map((e) => ({ time: e.time, ...e.payload }));

function runTo(w: WorldState, seconds: number): void {
  while (w.time < seconds) step(w, SYSTEMS, ctx);
}

describe("objectives", () => {
  it("start held by the defender and pass to the attacker when its land units are in one alone", () => {
    const w = createWorld({ seed: 1, units: [tank("a", 0)], objectives: [OBJ] });
    expect(w.objectives).toEqual([{ ...OBJ, holder: "defender", contested: false }]);
    // 1.5 km at 5 m/s: inside the circle after 300 s.
    applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: km(2) }] });
    runTo(w, 300);
    expect(w.objectives[0]!.holder).toBe("defender");
    runTo(w, 310);
    expect(w.objectives[0]!.holder).toBe("attacker");
    expect(eventsOf(w, "objectiveTaken")).toEqual([{ time: 300, objective: "o1", name: "Hill", side: "attacker", from: "defender" }]);
    // And it stays taken once the unit leaves.
    applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: km(0) }] });
    runTo(w, 900);
    expect(w.objectives[0]!.holder).toBe("attacker");
  });

  it("are contested, and stay with their holder, while both sides are inside", () => {
    const w = createWorld({ seed: 1, units: [tank("a", 1.8), tank("d", 2.2, { side: "defender" })], objectives: [OBJ] });
    step(w, [victory], ctx);
    step(w, [victory], ctx);
    expect(w.objectives[0]).toMatchObject({ holder: "defender", contested: true });
    expect(eventsOf(w, "objectiveContested")).toEqual([{ time: 0, objective: "o1", name: "Hill" }]);
    w.units = w.units.filter((u) => u.id !== "d");
    step(w, [victory], ctx);
    expect(w.objectives[0]).toMatchObject({ holder: "attacker", contested: false });
  });

  it("are taken back by the defender the same way", () => {
    const w = createWorld({ seed: 1, units: [tank("d", 2, { side: "defender" })], objectives: [{ ...OBJ, holder: "attacker" }] });
    step(w, [victory], ctx);
    expect(eventsOf(w, "objectiveTaken")).toEqual([{ time: 0, objective: "o1", name: "Hill", side: "defender", from: "attacker" }]);
  });

  it("are held only by land units that can still fight", () => {
    const broken = { ...live(tank("broken", 2)), broken: true };
    const wiped = live(landUnit("wiped", km(2), { elements: [{ ...tanks(1), count: 0 }] }));
    const depot = live(landUnit("depot", km(2), { mobility: null, elements: [tanks(1)] }));
    const ship = live(shipUnit("ship", km(2), { elements: [frigates(1)] }));
    const flight = createWorld({ seed: 1, units: [airUnit("f", km(2), { elements: [fighters(2)] })] }).units[0]!;
    for (const u of [broken, wiped, depot, ship, flight]) expect(holdsGround(u)).toBe(false);
    expect(holdsGround(live(tank("a", 2)))).toBe(true);
    const w = createWorld({ seed: 1, objectives: [OBJ] });
    w.units = [broken, wiped, depot, ship, flight];
    step(w, [victory], ctx);
    expect(w.objectives[0]!.holder).toBe("defender");
  });
});

describe("the outcome", () => {
  it("goes to the attacker once it has held the objectives it needs for long enough, and then stands", () => {
    const w = createWorld({ seed: 1, units: [tank("a", 2)], objectives: [OBJ, { ...OBJ, id: "o2", position: km(10) }], victory: RULES });
    runTo(w, 600);
    expect(w.victory).toMatchObject({ holdingSince: 0, outcome: null });
    step(w, SYSTEMS, ctx);
    expect(w.victory!.outcome).toEqual({ winner: "attacker", time: 600, reason: "held" });
    expect(eventsOf(w, "outcome")).toEqual([{ time: 600, winner: "attacker", reason: "held", held: 1 }]);
    // Losing the objective afterwards changes nothing.
    w.units = [tank("d", 2, { side: "defender" })].map(live);
    runTo(w, 8000);
    expect(w.objectives[0]!.holder).toBe("defender");
    expect(w.victory!.outcome).toEqual({ winner: "attacker", time: 600, reason: "held" });
    expect(eventsOf(w, "outcome")).toHaveLength(1);
  });

  it("starts the hold again when the attacker loses an objective it needs", () => {
    const w = createWorld({ seed: 1, units: [tank("a", 2)], objectives: [OBJ], victory: RULES });
    runTo(w, 300);
    w.units.push(live(tank("d", 2.1, { side: "defender" })));
    // Contested: still the attacker's.
    runTo(w, 400);
    expect(w.victory!.holdingSince).toBe(0);
    w.units = w.units.filter((u) => u.id !== "a");
    runTo(w, 405);
    expect(w.objectives[0]!.holder).toBe("defender");
    expect(w.victory!.holdingSince).toBeNull();
  });

  it("goes to the defender at the time limit when the attacker has not won by then", () => {
    const w = createWorld({ seed: 1, units: [tank("a", 0)], objectives: [OBJ], victory: { ...RULES, timeLimit: 3600 } });
    runTo(w, 3605);
    expect(w.victory!.outcome).toEqual({ winner: "defender", time: 3600, reason: "timeLimit" });
  });

  it("never comes without victory rules", () => {
    const w = createWorld({ seed: 1, units: [tank("a", 2)], objectives: [OBJ] });
    runTo(w, 7200);
    expect(w.victory).toBeNull();
    expect(w.objectives[0]!.holder).toBe("attacker");
    expect(eventsOf(w, "outcome")).toEqual([]);
  });
});

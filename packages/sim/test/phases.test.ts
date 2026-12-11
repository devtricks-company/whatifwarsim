import { describe, expect, it } from "vitest";
import { applyCommand, cloneWorld, commandsFromEvents, createWorld, hashState, phases, step, SYSTEMS, type PhaseSpec, type SimContext, type WorldState } from "../src";
import { airUnit, ctxWith, fighters, km, landUnit, tanks } from "./helpers";

const ctx = ctxWith(null);
const unitOf = (w: WorldState, id: string) => w.units.find((u) => u.id === id);
const phaseOf = (w: WorldState, id: string) => w.phases.find((p) => p.id === id)!;
const eventsOf = (w: WorldState, type: string): Record<string, unknown>[] => w.events.filter((e) => e.type === type).map((e) => ({ time: e.time, ...e.payload }));
// Without a grid, land units move at 5 m/s: 1 km in 200 s.
const tank = (id: string, x: number) => landUnit(id, km(x), { elements: [tanks(1)] });
const move = (x: number) => [{ kind: "move" as const, to: km(x) }];

function runTo(w: WorldState, c: SimContext, seconds: number): void {
  while (w.time < seconds) step(w, SYSTEMS, c);
}

describe("phases", () => {
  it("start at their time, giving their units new orders as the plan, and end once the units have carried them out", () => {
    const w = createWorld({
      seed: 1,
      units: [tank("a", 0), tank("b", 0)],
      phases: [{ id: "p1", side: "attacker", name: "Advance", start: { kind: "at", at: 600 }, tasks: [{ unit: "a", orders: move(1) }, { unit: "b", orders: move(2) }] }],
    });
    applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: move(-5) });
    runTo(w, ctx, 600);
    expect(phaseOf(w, "p1")).toMatchObject({ armedAt: null, startedAt: null });
    step(w, SYSTEMS, ctx);
    expect(phaseOf(w, "p1")).toMatchObject({ armedAt: 600, startedAt: 600, pending: ["a", "b"] });
    // The phase's orders replace the ones the unit had.
    expect(unitOf(w, "a")!.orders.map((o) => o.to)).toEqual([km(1)]);
    expect(eventsOf(w, "phaseStarted")).toEqual([{ time: 600, phase: "p1", name: "Advance", side: "attacker" }]);
    expect(w.events.filter((e) => e.type === "command" && e.payload?.by === "plan").map((e) => [e.time, e.payload!.phase])).toEqual([
      [600, "p1"],
      [600, "p1"],
    ]);
    // After 600 s on its old orders a is 3 km west, 4 km (800 s) from its new point; b has 2 km (400 s) to go.
    runTo(w, ctx, 1200);
    expect(phaseOf(w, "p1")).toMatchObject({ pending: ["a"], endedAt: null });
    runTo(w, ctx, 1600);
    expect(phaseOf(w, "p1").endedAt).toBeGreaterThan(1300);
    expect(eventsOf(w, "phaseEnded")).toEqual([{ time: phaseOf(w, "p1").endedAt, phase: "p1", name: "Advance", side: "attacker" }]);
  });

  it("follow other phases, when they start or end, after a delay", () => {
    const specs: PhaseSpec[] = [
      { id: "p1", side: "attacker", name: "One", start: { kind: "at", at: 100 }, tasks: [{ unit: "a", orders: move(1) }] },
      { id: "p2", side: "attacker", name: "Two", start: { kind: "phase", phase: "p1", when: "starts", delay: 0 }, tasks: [] },
      { id: "p3", side: "attacker", name: "Three", start: { kind: "phase", phase: "p1", when: "ends", delay: 120 }, tasks: [{ unit: "a", orders: move(0) }] },
    ];
    const w = createWorld({ seed: 1, units: [tank("a", 0)], phases: specs });
    runTo(w, ctx, 200);
    // Two starts with One, and has nothing to wait for.
    expect([phaseOf(w, "p1").startedAt, phaseOf(w, "p2").startedAt, phaseOf(w, "p2").endedAt]).toEqual([100, 100, 100]);
    expect(phaseOf(w, "p3").armedAt).toBeNull();
    // One's unit has 1 km to go: 200 s.
    runTo(w, ctx, 1000);
    const ended = phaseOf(w, "p1").endedAt!;
    expect(ended).toBeGreaterThanOrEqual(300);
    expect(phaseOf(w, "p3")).toMatchObject({ armedAt: ended, startedAt: ended + 120 });
  });

  it("start a delay after the attacker comes to hold an objective", () => {
    const w = createWorld({
      seed: 1,
      units: [tank("d", 20)],
      objectives: [{ id: "o1", name: "Hill", position: km(10), radiusM: 500 }],
      phases: [{ id: "p1", side: "defender", name: "Counter-attack", start: { kind: "objectiveTaken", objective: "o1", delay: 300 }, tasks: [{ unit: "d", orders: move(10) }] }],
    });
    runTo(w, ctx, 600);
    expect(phaseOf(w, "p1").armedAt).toBeNull();
    w.objectives[0]!.holder = "attacker";
    runTo(w, ctx, 700);
    expect(phaseOf(w, "p1")).toMatchObject({ armedAt: 600, startedAt: null });
    runTo(w, ctx, 905);
    expect(phaseOf(w, "p1").startedAt).toBe(900);
    expect(unitOf(w, "d")!.orders).toHaveLength(1);
  });

  it("give a unit still to arrive its orders on arrival, and wait for it", () => {
    const w = createWorld({
      seed: 1,
      reinforcements: [{ arrivesAt: 1200, unit: tank("r", 0), orders: move(5) }],
      phases: [{ id: "p1", side: "attacker", name: "Reserve", start: { kind: "at", at: 0 }, tasks: [{ unit: "r", orders: move(-1) }] }],
    });
    runTo(w, ctx, 600);
    expect(w.reinforcements[0]!.orders).toEqual(move(-1));
    expect(phaseOf(w, "p1")).toMatchObject({ startedAt: 0, pending: ["r"], endedAt: null });
    runTo(w, ctx, 1300);
    expect(unitOf(w, "r")!.orders.map((o) => o.to)).toEqual([km(-1)]);
    runTo(w, ctx, 1500);
    expect(phaseOf(w, "p1").endedAt).not.toBeNull();
  });

  it("do not wait for units whose orders were refused, that hold, or are gone", () => {
    const w = createWorld({
      seed: 1,
      units: [tank("a", 0)],
      phases: [
        {
          id: "p1",
          side: "attacker",
          name: "Hold",
          start: { kind: "at", at: 0 },
          tasks: [
            { unit: "a", orders: [] },
            { unit: "gone", orders: move(1) },
            { unit: "a", orders: [{ kind: "attack", target: "nobody" }] },
          ],
        },
      ],
    });
    step(w, [phases], ctx);
    expect(phaseOf(w, "p1")).toMatchObject({ startedAt: 0, endedAt: 0, pending: [] });
    expect(eventsOf(w, "commandRejected").map((e) => [e.by, e.phase])).toEqual([
      ["plan", "p1"],
      ["plan", "p1"],
    ]);
  });

  it("with a patrol in them never end", () => {
    const w = createWorld({
      seed: 1,
      units: [airUnit("f", km(0), { elements: [fighters(2)] })],
      phases: [{ id: "p1", side: "attacker", name: "Cover", start: { kind: "at", at: 0 }, tasks: [{ unit: "f", orders: [{ kind: "patrol", to: km(20) }] }] }],
    });
    runTo(w, ctx, 3 * 3600);
    expect(phaseOf(w, "p1")).toMatchObject({ startedAt: 0, endedAt: null, pending: ["f"] });
  });

  it("replay exactly: the phases give their orders again", () => {
    const start = createWorld({
      seed: 3,
      units: [tank("a", 0), tank("b", 1)],
      phases: [
        { id: "p1", side: "attacker", name: "One", start: { kind: "at", at: 300 }, tasks: [{ unit: "a", orders: move(2) }] },
        { id: "p2", side: "attacker", name: "Two", start: { kind: "phase", phase: "p1", when: "ends", delay: 60 }, tasks: [{ unit: "b", orders: move(4) }] },
      ],
    });
    const live = cloneWorld(start);
    runTo(live, ctx, 200);
    applyCommand(live, ctx, { kind: "setOrders", unit: "b", orders: move(3) });
    runTo(live, ctx, 3600);
    expect(phaseOf(live, "p2").startedAt).not.toBeNull();
    const commands = commandsFromEvents(live.events);
    expect(commands).toHaveLength(1);
    const replay = cloneWorld(start);
    while (replay.time < 3600) {
      for (const c of commands) if (c.tick === replay.tick) applyCommand(replay, ctx, c.command);
      step(replay, SYSTEMS, ctx);
    }
    expect(hashState(replay)).toBe(hashState(live));
  });
});

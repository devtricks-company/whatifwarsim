import { describe, expect, it } from "vitest";
import {
  applyCommand,
  cloneWorld,
  commandsFromEvents,
  createWorld,
  hashState,
  runTicks,
  step,
  SYSTEMS,
  type CreateWorldOptions,
  type SimContext,
  type WorldState,
} from "../src";
import { airUnit, ctxWith, fighters, heavyTanks, km, landingShips, landUnit, OPTICS, shipUnit } from "./helpers";

const ctx = ctxWith(null);
const unitOf = (w: WorldState, id: string) => w.units.find((u) => u.id === id);
const eventsOf = (w: WorldState, type: string): Record<string, unknown>[] => w.events.filter((e) => e.type === type).map((e) => ({ time: e.time, ...e.payload }));

/** Run ticks until the clock reads `seconds`. */
function runTo(w: WorldState, c: SimContext, seconds: number): void {
  while (w.time < seconds) step(w, SYSTEMS, c);
}

describe("units not ready at H-hour", () => {
  it("hold their orders until their time, then carry them out", () => {
    const w = createWorld({ seed: 1, units: [landUnit("a", km(0), { maxSpeedKph: 36, readyAt: 600 })] });
    expect(unitOf(w, "a")!.readyAt).toBe(600);
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: km(10) }] })).toBe(true);
    runTo(w, ctx, 600);
    expect(unitOf(w, "a")!.position).toEqual(km(0));
    expect(unitOf(w, "a")!.orders).toHaveLength(1);
    step(w, SYSTEMS, ctx);
    // Ready in the tick at 600 s, and 5 s over open ground at 5 m/s since.
    expect(unitOf(w, "a")!.readyAt).toBeNull();
    expect(eventsOf(w, "unitReady")).toEqual([{ time: 600, unit: "a", side: "attacker" }]);
    expect(unitOf(w, "a")!.position.lon).toBeCloseTo(km(0.025).lon, 9);
  });

  it("start ready when their time is H-hour or before", () => {
    const w = createWorld({ seed: 1, units: [landUnit("a", km(0), { readyAt: 0 }), landUnit("b", km(1), { readyAt: null }), landUnit("c", km(2))] });
    expect(w.units.map((u) => u.readyAt)).toEqual([null, null, null]);
  });

  it("see, are seen and fire back meanwhile", () => {
    const w = createWorld({
      seed: 1,
      units: [
        landUnit("a", km(0), { readyAt: 3600, sensors: [OPTICS], elements: [heavyTanks(4)] }),
        landUnit("d", km(1), { side: "defender", sensors: [OPTICS], elements: [heavyTanks(4)] }),
      ],
    });
    runTicks(w, SYSTEMS, ctx, 120);
    const gained = eventsOf(w, "contactGained").map((e) => [e.side, e.unit]);
    expect(gained).toContainEqual(["attacker", "d"]);
    expect(gained).toContainEqual(["defender", "a"]);
    expect(eventsOf(w, "fireOpened").map((e) => e.unit)).toContain("a");
  });

  it("keep a flight on the ground until its time", () => {
    const w = createWorld({ seed: 1, units: [airUnit("f", km(0), { elements: [fighters(2)], readyAt: 300 })] });
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "f", orders: [{ kind: "patrol", to: km(50) }] })).toBe(true);
    runTo(w, ctx, 300);
    expect(unitOf(w, "f")!.flight!.status).toBe("ready");
    expect(unitOf(w, "f")!.position).toEqual(km(0));
    step(w, SYSTEMS, ctx);
    expect(unitOf(w, "f")!.flight!.status).toBe("airborne");
    expect(eventsOf(w, "tookOff")).toEqual([{ time: 300, unit: "f" }]);
  });

  it("board no ship, even with it alongside", () => {
    const w = createWorld({
      seed: 1,
      units: [shipUnit("s", km(0.5), { elements: [landingShips(1)] }), landUnit("m", km(0), { elements: [heavyTanks(1)], readyAt: 120 })],
    });
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "m", orders: [{ kind: "embark", ship: "s" }] })).toBe(true);
    runTo(w, ctx, 120);
    expect(unitOf(w, "m")).toBeDefined();
    expect(unitOf(w, "s")!.embarked).toEqual([]);
    runTicks(w, SYSTEMS, ctx, 200);
    expect(unitOf(w, "s")!.embarked.map((u) => u.id)).toEqual(["m"]);
  });
});

describe("reinforcements", () => {
  const options = (): CreateWorldOptions => ({
    seed: 7,
    units: [landUnit("a", km(0), { elements: [heavyTanks(2)] }), landUnit("d", km(20), { side: "defender", elements: [heavyTanks(2)] })],
    reinforcements: [
      { arrivesAt: 900, unit: landUnit("late", km(-5), { maxSpeedKph: 36, elements: [heavyTanks(4)] }), orders: [{ kind: "move", to: km(5) }] },
      { arrivesAt: 300, unit: airUnit("f", km(-50), { elements: [fighters(2)] }), orders: [{ kind: "patrol", to: km(10) }] },
      { arrivesAt: 900, unit: shipUnit("s", km(0, 5), { elements: [landingShips(1)], embarked: [landUnit("m", km(0), { elements: [heavyTanks(1)] })] }) },
    ],
  });

  it("wait out of play, earliest first, in the order given for the same time", () => {
    const w = createWorld(options());
    expect(w.reinforcements.map((r) => [r.unit.id, r.arrivesAt])).toEqual([
      ["f", 300],
      ["late", 900],
      ["s", 900],
    ]);
    expect(w.units.map((u) => u.id)).toEqual(["a", "d"]);
    // Nothing can be ordered to go after them, nor be given orders.
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "late", orders: [] })).toBe(false);
  });

  it("arrive at their time where they stand, with the units aboard, and are given their orders", () => {
    const w = createWorld(options());
    runTo(w, ctx, 300);
    expect(w.units.map((u) => u.id)).toEqual(["a", "d"]);
    step(w, SYSTEMS, ctx);
    expect(w.units.map((u) => u.id)).toEqual(["a", "d", "f"]);
    // A flight arrives at its base, fuelled and armed, and takes off on its orders in the same tick.
    expect(unitOf(w, "f")!.flight).toMatchObject({ status: "airborne", base: km(-50), fuelSeconds: 3600 - 5 });
    runTo(w, ctx, 905);
    expect(w.units.map((u) => u.id)).toEqual(["a", "d", "f", "late", "s"]);
    expect(unitOf(w, "late")!.position.lon).toBeGreaterThan(km(-5).lon);
    expect(unitOf(w, "s")!.embarked.map((u) => u.id)).toEqual(["m"]);
    expect(eventsOf(w, "arrived")).toEqual([
      { time: 300, unit: "f", side: "attacker" },
      { time: 900, unit: "late", side: "attacker" },
      { time: 900, unit: "s", side: "attacker" },
    ]);
    // The orders come from the plan.
    const commands = w.events.filter((e) => e.type === "command").map((e) => [e.time, e.payload!.by, (e.payload!.command as { unit: string }).unit]);
    expect(commands).toEqual([
      [300, "plan", "f"],
      [900, "plan", "late"],
    ]);
    expect(w.reinforcements).toEqual([]);
  });

  it("are given only orders that still fit", () => {
    const w = createWorld({
      seed: 1,
      reinforcements: [{ arrivesAt: 60, unit: landUnit("late", km(0), { elements: [heavyTanks(1)] }), orders: [{ kind: "attack", target: "nobody" }] }],
    });
    runTo(w, ctx, 65);
    expect(unitOf(w, "late")!.orders).toEqual([]);
    expect(eventsOf(w, "commandRejected")).toMatchObject([{ time: 60, by: "plan" }]);
  });

  it("are taken over by the computer playing their side", () => {
    const w = createWorld({ seed: 1, reinforcements: [{ arrivesAt: 60, unit: landUnit("late", km(3), { side: "defender" }) }] });
    applyCommand(w, ctx, { kind: "setAi", side: "defender", enabled: true });
    runTo(w, ctx, 125);
    expect(w.ai.defender!.posts).toEqual({ late: km(3) });
  });

  it("replay exactly from the start state and the player's commands", () => {
    const start = createWorld(options());
    const live = cloneWorld(start);
    runTo(live, ctx, 600);
    applyCommand(live, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: km(3) }] });
    runTo(live, ctx, 1800);
    const commands = commandsFromEvents(live.events);
    // The plan's orders are given again by the arrivals, not replayed.
    expect(commands.map((c) => c.tick)).toEqual([120]);
    const replay = cloneWorld(start);
    while (replay.time < 1800) {
      for (const c of commands) if (c.tick === replay.tick) applyCommand(replay, ctx, c.command);
      step(replay, SYSTEMS, ctx);
    }
    expect(hashState(replay)).toBe(hashState(live));
  });
});

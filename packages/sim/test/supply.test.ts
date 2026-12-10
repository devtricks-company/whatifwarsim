import { describe, expect, it } from "vitest";
import {
  applyCommand,
  cargoCapacityT,
  cloneWorld,
  commandsFromEvents,
  createWorld,
  distanceM,
  hashState,
  inCombat,
  reportShortages,
  runTicks,
  SYSTEMS,
  type Command,
  type ElementState,
  type SimEvent,
  type UnitSpec,
  type UnitState,
  type WorldState,
} from "../src";
import { ctxWith, guns, km, landUnit, OPTICS, tanks, TEST_SUPPLY } from "./helpers";

const ctx = ctxWith(null);
/** Ticks per handover (60 s handovers, 5 s ticks). */
const HANDOVER = TEST_SUPPLY.intervalSeconds / 5;

/** `count` tanks whose gun carries `load` shots and whose tanks hold 2 t of fuel. */
const loadedTanks = (count: number, load: number): ElementState => ({ ...tanks(count), weapons: [{ weapon: "gun", count: 1, load }], fuelT: 2 });
/** `count` trucks carrying 5 t each. */
const trucks = (count: number): ElementState => ({ platform: "truck", name: "Truck", targetClass: "light-armor", count, initial: count, weapons: [], cargoT: 5 });
/** `count` depot sites storing `t` tonnes each. */
const sites = (count: number, t: number): ElementState => ({ platform: "site", name: "Site", targetClass: "structure", count, initial: count, weapons: [], cargoT: t });

const unitOf = (w: WorldState, id: string): UnitState => w.units.find((u) => u.id === id)!;
const eventsOf = (w: WorldState, type: string): SimEvent[] => w.events.filter((e) => e.type === type);
const depot = (id: string, position = km(0), extra: Partial<UnitSpec> = {}) =>
  landUnit(id, position, { mobility: null, maxSpeedKph: 0, targetClass: "structure", elements: [sites(1, 100)], ...extra });
const supplyUnit = (id: string, position: ReturnType<typeof km>, extra: Partial<UnitSpec> = {}) =>
  landUnit(id, position, { mobility: "wheeled", targetClass: "light-armor", elements: [trucks(2)], ...extra });

describe("ammunition", () => {
  it("lets a weapon with a load fire only the shots it carries, reporting when it runs low and when it is empty", () => {
    const w = createWorld({
      seed: 1,
      units: [
        landUnit("a", km(0), { elements: [loadedTanks(2, 5)], sensors: [OPTICS] }),
        landUnit("d", km(1), { side: "defender", elements: [{ ...tanks(40), weapons: [] }] }),
      ],
    });
    runTicks(w, SYSTEMS, ctx, 120);
    // 2 tanks × 1 shot each per 15 s round: 10 shots last 5 rounds.
    expect(unitOf(w, "a").elements[0]!.weapons[0]!.rounds).toBe(0);
    expect(eventsOf(w, "ammoLow").map((e) => e.payload)).toEqual([{ unit: "a", weapon: "gun" }]);
    expect(eventsOf(w, "ammoOut").map((e) => e.payload)).toEqual([{ unit: "a", weapon: "gun" }]);
    expect(eventsOf(w, "ammoLow")[0]!.time).toBeLessThan(eventsOf(w, "ammoOut")[0]!.time);
    // Empty: it no longer fires.
    expect(unitOf(w, "a").firing).toEqual([]);
    const lost = eventsOf(w, "losses").reduce((n, e) => n + (e.payload!.lost as Record<string, number>).tank!, 0);
    expect(lost).toBeLessThanOrEqual(10);
  });
});

describe("shortage reports", () => {
  it("reports low, then out, once each, until the level is back above the low mark", () => {
    const w = createWorld({ seed: 1, units: [landUnit("a", km(0), { elements: [loadedTanks(1, 100)], fuelRangeKm: 100 })] });
    const a = unitOf(w, "a");
    const reported: string[] = [];
    const at = (rounds: number, fuel = 1) => {
      a.elements[0]!.weapons[0]!.rounds = rounds;
      a.fuel = fuel;
      const n = w.events.length;
      reportShortages(w, a, TEST_SUPPLY);
      reported.push(w.events.slice(n).map((e) => e.type).join(",") || "-");
    };
    at(30);
    at(20);
    at(0);
    // Kept going on a trickle: nothing new to report.
    at(3);
    at(0);
    at(10);
    at(50);
    at(0, 0.1);
    expect(reported).toEqual(["-", "ammoLow", "ammoOut", "-", "-", "-", "-", "fuelLow,ammoOut"]);
    expect(a.shortages).toEqual({ fuel: "low", "ammo:gun": "out" });
  });
});

describe("fuel", () => {
  it("is burnt driving, and a unit stops where it runs dry and keeps its orders", () => {
    const w = createWorld({ seed: 1, units: [landUnit("a", km(0), { elements: [loadedTanks(2, 5)], fuelRangeKm: 0.5 })] });
    expect(unitOf(w, "a").fuel).toBe(1);
    applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: km(2) }] });
    // 18 km/h is 25 m a tick: 0.5 km of fuel lasts 20 ticks.
    runTicks(w, SYSTEMS, ctx, 10);
    expect(unitOf(w, "a").fuel).toBeCloseTo(0.5, 9);
    runTicks(w, SYSTEMS, ctx, 30);
    const a = unitOf(w, "a");
    expect(a.fuel).toBe(0);
    expect(distanceM(km(0), a.position)).toBeCloseTo(500, 3);
    expect(a.orders).toMatchObject([{ kind: "move" }]);
    expect(eventsOf(w, "fuelLow").map((e) => [e.tick, e.payload])).toEqual([[15, { unit: "a" }]]);
    expect(eventsOf(w, "fuelOut").map((e) => [e.tick, e.payload])).toEqual([[19, { unit: "a" }]]);
  });

  it("is not used by soldiers on foot or by units standing still", () => {
    const w = createWorld({ seed: 1, units: [landUnit("inf", km(0), { mobility: "foot" }), landUnit("a", km(1), { elements: [loadedTanks(1, 5)], fuelRangeKm: 100 })] });
    expect(unitOf(w, "inf").fuel).toBeNull();
    runTicks(w, SYSTEMS, ctx, 20);
    expect(unitOf(w, "a").fuel).toBe(1);
  });
});

describe("resupply", () => {
  /** Half-empty tanks with empty guns, 500 m from a supply unit carrying 10 t. */
  function start(extra: { tank?: Partial<UnitSpec>; truck?: Partial<UnitSpec> } = {}): WorldState {
    const w = createWorld({
      seed: 1,
      units: [landUnit("a", km(0), { elements: [loadedTanks(2, 30)], fuelRangeKm: 100, ...extra.tank }), supplyUnit("s", km(0.5), extra.truck)],
    });
    const a = unitOf(w, "a");
    a.fuel = 0.5;
    a.elements[0]!.weapons[0]!.rounds = 0;
    return w;
  }

  it("hands fuel and ammunition over a little at a time from a supply unit nearby, paid for by weight", () => {
    const w = start();
    expect(unitOf(w, "s").cargo).toBe(10);
    runTicks(w, SYSTEMS, ctx, 1);
    const a = unitOf(w, "a");
    const s = unitOf(w, "s");
    // One handover is 1/60 of a full load: of 4 t of fuel and of the 60 shots.
    expect(a.fuel).toBeCloseTo(0.5 + 1 / 60, 12);
    expect(a.elements[0]!.weapons[0]!.rounds).toBe(1);
    expect(s.cargo).toBeCloseTo(10 - 4 / 60 - 0.01, 12);
    expect(a.resupplying).toBe("s");
    expect(eventsOf(w, "resupplyStarted").map((e) => e.payload)).toEqual([{ unit: "a", by: "s" }]);

    // A fight pauses it: nothing is handed over, and it is not reported again when it resumes.
    a.suppression = 0.5;
    runTicks(w, SYSTEMS, ctx, HANDOVER);
    expect(a.fuel).toBeCloseTo(0.5 + 1 / 60, 12);
    expect(a.resupplying).toBe("s");
    a.suppression = 0;

    // Full after an hour: 2 t of fuel and 60 shots of 10 kg.
    runTicks(w, SYSTEMS, ctx, 60 * HANDOVER);
    expect(a.fuel).toBe(1);
    expect(a.elements[0]!.weapons[0]!.rounds).toBe(60);
    expect(s.cargo).toBeCloseTo(10 - 2 - 0.6, 9);
    expect(eventsOf(w, "resupplied").map((e) => e.payload)).toEqual([{ unit: "a", by: "s" }]);
    expect(eventsOf(w, "resupplyStarted")).toHaveLength(1);
    expect(a.resupplying).toBeNull();
  });

  it("does not reach units out of range, on the move or in combat, nor come from a supply unit on the move or broken", () => {
    const blocked = (w: WorldState) => {
      runTicks(w, SYSTEMS, ctx, 1);
      return unitOf(w, "a").fuel === 0.5 && unitOf(w, "s").cargo === 10;
    };
    expect(blocked(start({ truck: { position: km(1.5) } }))).toBe(true);
    const moving = start();
    applyCommand(moving, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: km(-2) }] });
    expect(unitOf(moving, "a").fuel).toBe(0.5);
    runTicks(moving, SYSTEMS, ctx, 1);
    expect(unitOf(moving, "s").cargo).toBe(10);
    const suppressed = start();
    unitOf(suppressed, "a").suppression = 0.5;
    expect(blocked(suppressed)).toBe(true);
    const barely = start();
    unitOf(barely, "a").suppression = 0.06;
    expect(blocked(barely)).toBe(true);
    // Firing is reset by each combat round, so the rule is checked directly.
    expect(inCombat({ firing: [{ target: "x", indirect: false }], suppression: 0 }, TEST_SUPPLY)).toBe(true);
    expect(inCombat({ firing: [], suppression: 0.05 }, TEST_SUPPLY)).toBe(false);
    const truckMoving = start();
    applyCommand(truckMoving, ctx, { kind: "setOrders", unit: "s", orders: [{ kind: "move", to: km(3) }] });
    expect(blocked(truckMoving)).toBe(true);
    const truckBroken = start();
    unitOf(truckBroken, "s").broken = true;
    expect(blocked(truckBroken)).toBe(true);
  });

  it("lets a supply unit fuel itself from its own cargo, without news", () => {
    const w = createWorld({ seed: 1, units: [supplyUnit("s", km(0), { fuelRangeKm: 100, elements: [{ ...trucks(2), fuelT: 0.25 }] })] });
    unitOf(w, "s").fuel = 0.5;
    runTicks(w, SYSTEMS, ctx, 1);
    expect(unitOf(w, "s").fuel).toBeCloseTo(0.5 + 1 / 60, 12);
    expect(unitOf(w, "s").cargo).toBeCloseTo(10 - 0.5 / 60, 12);
    expect(unitOf(w, "s").resupplying).toBe("s");
    expect(w.events.filter((e) => e.type !== "command")).toEqual([]);
  });

  it("reloads supply units at a depot, and a depot hands out its stock until it is exhausted", () => {
    const w = createWorld({ seed: 1, units: [depot("dep", km(0), { elements: [sites(1, 1)] }), supplyUnit("s", km(0.5))] });
    unitOf(w, "s").cargo = 0;
    runTicks(w, SYSTEMS, ctx, 1);
    // 1/60 of the trucks' 10 t.
    expect(unitOf(w, "s").cargo).toBeCloseTo(10 / 60, 12);
    expect(unitOf(w, "s").resupplying).toBe("dep");
    runTicks(w, SYSTEMS, ctx, 10 * HANDOVER);
    expect(unitOf(w, "s").cargo).toBeCloseTo(1, 9);
    expect(unitOf(w, "dep").cargo).toBe(0);
    expect(eventsOf(w, "supplyExhausted").map((e) => e.payload)).toEqual([{ unit: "dep" }]);
    // A depot is not refilled from a supply unit.
    runTicks(w, SYSTEMS, ctx, 2 * HANDOVER);
    expect(unitOf(w, "dep").cargo).toBe(0);
  });

  it("loses the cargo of trucks destroyed", () => {
    const w = createWorld({
      seed: 4,
      units: [landUnit("a", km(0), { elements: [tanks(10)], sensors: [OPTICS] }), supplyUnit("s", km(1), { side: "defender" })],
    });
    for (let i = 0; i < 200 && !eventsOf(w, "losses").length; i++) runTicks(w, SYSTEMS, ctx, 1);
    expect(eventsOf(w, "losses").length).toBeGreaterThan(0);
    const s = w.units.find((u) => u.id === "s");
    if (s) {
      expect(s.elements[0]!.count).toBeLessThan(2);
      expect(s.cargo).toBe(cargoCapacityT(s));
    } else expect(eventsOf(w, "unitDestroyed").map((e) => e.payload!.unit)).toEqual(["s"]);
  });
});

describe("fixed installations", () => {
  it("never move and take no orders", () => {
    const w = createWorld({ seed: 1, units: [depot("dep")] });
    expect(unitOf(w, "dep").fuel).toBeNull();
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "dep", orders: [{ kind: "move", to: km(1) }] })).toBe(false);
    expect(w.events.at(-1)!.payload!.reason).toBe("dep is a fixed installation and cannot move or attack");
    runTicks(w, SYSTEMS, ctx, 20);
    expect(unitOf(w, "dep").position).toEqual(km(0));
  });
});

describe("determinism with supply", () => {
  const start = () => {
    const w = createWorld({
      seed: 17,
      units: [
        landUnit("a", km(0), { elements: [loadedTanks(4, 6)], fuelRangeKm: 3, sensors: [OPTICS] }),
        landUnit("g", km(-4), { elements: [{ ...guns(4), weapons: [{ weapon: "howitzer", count: 1, load: 3 }] }], sensors: [OPTICS] }),
        supplyUnit("s", km(-3.5)),
        depot("dep", km(-6)),
        landUnit("d", km(3), { side: "defender", elements: [{ ...tanks(30), weapons: [] }], sensors: [OPTICS] }),
      ],
    });
    return w;
  };
  const commands: { tick: number; command: Command }[] = [
    { tick: 0, command: { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: km(1.5) }] } },
    { tick: 200, command: { kind: "setOrders", unit: "s", orders: [{ kind: "move", to: km(-5.5) }] } },
  ];
  const run = (w: WorldState, until: number, cmds: typeof commands) => {
    while (w.tick < until) {
      for (const c of cmds) if (c.tick === w.tick) applyCommand(w, ctx, c.command);
      runTicks(w, SYSTEMS, ctx, 1);
    }
  };

  it("replays a run with fuel, ammunition and resupply exactly, from the start or from a snapshot", () => {
    const a = start();
    run(a, 900, commands);
    for (const type of ["ammoOut", "resupplyStarted", "losses"]) expect(eventsOf(a, type).length, type).toBeGreaterThan(0);
    const replay = start();
    run(replay, 900, commandsFromEvents(a.events));
    expect(hashState(replay)).toBe(hashState(a));
    const half = start();
    run(half, 420, commands);
    const resumed = cloneWorld(half);
    run(resumed, 900, commands);
    expect(hashState(resumed)).toBe(hashState(a));
  });
});

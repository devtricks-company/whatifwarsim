import { TerrainClass } from "@whatifsim/geo/grid";
import { describe, expect, it } from "vitest";
import {
  applyCommand,
  cloneWorld,
  commandsFromEvents,
  createWorld,
  distanceM,
  hashState,
  isMoving,
  mines,
  movement,
  planRoute,
  runTicks,
  SYSTEMS,
  type GeoPoint,
  type MinefieldSpec,
  type SimContext,
  type UnitSpec,
  type UnitState,
  type WorldState,
} from "../src";
import { at, ctxWith, frigates, km, landUnit, makeGrid, MINE_SONAR, minelayers, samplePath, shipUnit, sweepers, tanks } from "./helpers";

const unitOf = (w: WorldState, id: string): UnitState | undefined => w.units.find((u) => u.id === id);
const eventsOf = (w: WorldState, type: string) => w.events.filter((e) => e.type === type).map((e) => e.payload!);
const sum = (values: unknown[]) => values.reduce((n: number, v) => n + Number(v), 0);

/** The defender's field of 40 mines, 1 km across either way of its centre (the test naval model's radius). */
const field = (position: GeoPoint, mines = 40): MinefieldSpec => ({ side: "defender", weapon: "mine", position, radiusM: 1000, mines });

function world(units: UnitSpec[], minefields: MinefieldSpec[] = [], seed = 1): WorldState {
  return createWorld({ seed, units, minefields });
}

function send(w: WorldState, ctx: SimContext, unit: string, to: GeoPoint, kind: "move" | "layMines" = "move"): void {
  expect(applyCommand(w, ctx, { kind: "setOrders", unit, orders: [{ kind, to }] })).toBe(true);
}

/** Run the systems one tick at a time until `done`, recording what `watch` returns after each tick. */
function runUntil<T>(w: WorldState, ctx: SimContext, done: () => boolean, watch: () => T = () => undefined as T, limit = 2000): T[] {
  const seen: T[] = [];
  for (let i = 0; i < limit && !done(); i++) {
    runTicks(w, [movement, mines], ctx, 1);
    seen.push(watch());
  }
  expect(done()).toBe(true);
  return seen;
}

describe("laying mines", () => {
  const ctx = ctxWith(null);

  it("sails to the point and lays all its mines there at the weapon's rate, into a new field", () => {
    const w = world([shipUnit("l", km(0), { side: "defender", elements: [minelayers(1)] })]);
    send(w, ctx, "l", km(2), "layMines");
    const counts = runUntil(
      w,
      ctx,
      () => unitOf(w, "l")!.orders.length === 0,
      () => w.minefields[0]?.mines ?? 0,
    );
    // Two rails of six a minute: one mine a tick, from the tick it arrives (2 km at 10 m/s: 40 ticks).
    expect(counts.filter((n) => n > 0)).toEqual(Array.from({ length: 24 }, (_, i) => i + 1));
    expect(counts.indexOf(1)).toBeGreaterThanOrEqual(39);
    expect(w.minefields).toEqual([
      { id: "f1", side: "defender", weapon: "mine", position: km(2), radiusM: 1000, mines: 24, laid: 24, discovered: false, swept: 0 },
    ]);
    expect(eventsOf(w, "orderCompleted")).toEqual([{ unit: "l", order: "o1", remaining: 0, blocked: false, outcome: "laid", field: "f1", count: 24 }]);
    expect(eventsOf(w, "ammoOut")).toEqual([{ unit: "l", weapon: "mine" }]);
    expect(unitOf(w, "l")!.elements[0]!.weapons[0]!.rounds).toBe(0);
    expect(w.nextMinefieldId).toBe(2);
  });

  it("is under way until it gets there, then lays at a halt", () => {
    const w = world([shipUnit("l", km(0), { elements: [minelayers(1)] })]);
    send(w, ctx, "l", km(1), "layMines");
    runTicks(w, [movement, mines], ctx, 5);
    expect(isMoving(unitOf(w, "l")!)).toBe(true);
    runTicks(w, [movement, mines], ctx, 20);
    expect(w.minefields[0]?.mines).toBeGreaterThan(0);
    expect(isMoving(unitOf(w, "l")!)).toBe(false);
  });

  it("is an order only for ships with mines aboard", () => {
    const w = world([
      shipUnit("l", km(0), { elements: [minelayers(1, 1)] }),
      shipUnit("f", km(0, 1), { elements: [frigates(1)] }),
      landUnit("t", km(0, -1), { elements: [tanks(1)] }),
    ]);
    const lay = (unit: string) => applyCommand(w, ctx, { kind: "setOrders", unit, orders: [{ kind: "layMines", to: km(1) }] });
    expect(lay("t")).toBe(false);
    expect(lay("f")).toBe(false);
    expect(eventsOf(w, "commandRejected").map((p) => p.reason)).toEqual(["only ships lay mines", "f has no mines aboard"]);
    expect(lay("l")).toBe(true);
    runUntil(w, ctx, () => unitOf(w, "l")!.orders.length === 0);
    expect(lay("l")).toBe(false);
    // Mines are laid, not fired: they hurt nothing in combat.
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "l", orders: [{ kind: "attack", target: "f" }] })).toBe(false);
  });

  it("starts a new field when its field is gone while it is laying", () => {
    const w = world([shipUnit("l", km(0), { elements: [minelayers(1)] })]);
    send(w, ctx, "l", km(0.5), "layMines");
    runUntil(w, ctx, () => (w.minefields[0]?.mines ?? 0) >= 5);
    // Swept away by the enemy, say.
    w.minefields = [];
    runUntil(w, ctx, () => unitOf(w, "l")!.orders.length === 0);
    expect(w.minefields.map((f) => [f.id, f.laid])).toEqual([["f2", 19]]);
    expect(eventsOf(w, "orderCompleted")).toMatchObject([{ outcome: "laid", field: "f2", count: 19 }]);
  });
});

describe("mine strikes", () => {
  const ctx = ctxWith(null);

  it("sinks enemy ships sailing through a field, and tells their side where it is", () => {
    const w = world([shipUnit("a", km(0), { elements: [frigates(4)] })], [field(km(5))]);
    send(w, ctx, "a", km(10));
    const inside: boolean[] = [];
    for (let i = 0; i < 300; i++) {
      runTicks(w, [movement, mines], ctx, 1);
      const a = unitOf(w, "a");
      if (a) inside.push(distanceM(a.position, km(5)) <= 1000);
    }
    const strikes = eventsOf(w, "mineStrike");
    expect(strikes.length).toBeGreaterThan(0);
    const hits = sum(strikes.map((p) => p.hits));
    // Each mine set off is spent, and (pk 1) sinks a ship.
    expect(sum(strikes.map((p) => p.lost))).toBe(hits);
    expect(40 - (w.minefields[0]?.mines ?? 0)).toBe(hits);
    expect(sum(eventsOf(w, "losses").map((p) => (p.lost as Record<string, number>).frigate))).toBe(hits);
    expect(eventsOf(w, "minefieldFound")).toEqual([{ field: "f1", side: "attacker", by: "a", how: "strike" }]);
    expect(w.minefields[0]!.discovered).toBe(true);
    // Only inside the field: the first strike comes once it has sailed 4 km.
    expect(w.events.find((e) => e.type === "mineStrike")!.tick).toBeGreaterThanOrEqual(80);
    expect(inside.some(Boolean)).toBe(true);
  });

  it("spares the side that laid the field, ships at a halt, and mine countermeasures vessels", () => {
    const w = world(
      [
        shipUnit("own", km(0), { side: "defender", elements: [frigates(4)] }),
        shipUnit("halted", km(5, 0.5), { elements: [frigates(4)] }),
        shipUnit("mcm", km(0, -0.5), { elements: [sweepers(2)] }),
      ],
      [field(km(5), 200)],
    );
    send(w, ctx, "own", km(10));
    send(w, ctx, "mcm", km(10, -0.5));
    runTicks(w, [movement, mines], ctx, 300);
    expect(eventsOf(w, "mineStrike")).toEqual([]);
    expect(unitOf(w, "own")!.position).toEqual(km(10));
    expect(unitOf(w, "mcm")!.position).toEqual(km(10, -0.5));
  });

  it("strikes more often in a denser field", () => {
    const strikesIn = (mineCount: number) => {
      let n = 0;
      for (let seed = 1; seed <= 20; seed++) {
        const w = world([shipUnit("a", km(0), { elements: [frigates(1)] })], [field(km(5), mineCount)], seed);
        send(w, ctx, "a", km(10));
        runTicks(w, [movement, mines], ctx, 220);
        n += eventsOf(w, "mineStrike").length;
      }
      return n;
    };
    // One ship across 2 km: about 1 − e^(−0.06 × 40 × 4 / 40) ≈ 21 % with 4 mines, nearly certain with 40.
    expect(strikesIn(40)).toBeGreaterThan(strikesIn(4) + 5);
  });
});

describe("finding minefields and keeping out of them", () => {
  // Open sea, 20 × 10 km (40 × 20 cells of 500 m); a field in the middle.
  const grid = makeGrid(40, 20, { terrain: () => TerrainClass.Water });
  const ctx = ctxWith(grid);
  const from = at(grid, 2, 10);
  const to = at(grid, 37, 10);
  const centre = at(grid, 20, 10);
  const minDistance = (path: readonly GeoPoint[]) => Math.min(...samplePath(path).map((p) => distanceM(p, centre)));

  it("plans routes around fields the side knows of, straight through those it does not", () => {
    const w = world([shipUnit("a", from, { elements: [frigates(1)] }), shipUnit("mcm", from, { elements: [sweepers(1)] })], [field(centre)]);
    send(w, ctx, "a", to);
    expect(minDistance(unitOf(w, "a")!.orders[0]!.path)).toBeLessThan(1000);
    w.minefields[0]!.discovered = true;
    send(w, ctx, "a", to);
    send(w, ctx, "mcm", to);
    expect(minDistance(unitOf(w, "a")!.orders[0]!.path)).toBeGreaterThan(1000);
    // Mine countermeasures vessels go straight in.
    expect(minDistance(unitOf(w, "mcm")!.orders[0]!.path)).toBeLessThan(1000);
  });

  it("still reaches a point inside a field, and gets out of one by the shortest way", () => {
    const area = { position: centre, radiusM: 1000 };
    const ship = shipUnit("a", from);
    const into = planRoute(ctx, ship, from, centre, [area]);
    expect(into.blocked).toBe(false);
    expect(into.path.at(-1)).toEqual(centre);
    const out = planRoute(ctx, ship, centre, at(grid, 20, 0), [area]);
    expect(out.blocked).toBe(false);
    expect(out.path.at(-1)).toEqual(at(grid, 20, 0));
  });

  it("finds a field with a mine-hunting sonar and changes course round it", () => {
    const w = world([shipUnit("a", from, { elements: [frigates(2)], sensors: [MINE_SONAR] })], [field(centre)]);
    send(w, ctx, "a", to);
    const distances = runUntil(
      w,
      ctx,
      () => unitOf(w, "a")!.orders.length === 0,
      () => distanceM(unitOf(w, "a")!.position, centre),
    );
    const found = eventsOf(w, "minefieldFound");
    expect(found).toEqual([{ field: "f1", side: "attacker", by: "a", how: "sensor" }]);
    // Found 2 km from its edge.
    expect(distances[w.events.find((e) => e.type === "minefieldFound")!.tick]).toBeGreaterThan(2900);
    expect(eventsOf(w, "rerouted")).toEqual([{ unit: "a", order: "o1", field: "f1" }]);
    expect(Math.min(...distances)).toBeGreaterThan(1000);
    expect(eventsOf(w, "mineStrike")).toEqual([]);
    expect(unitOf(w, "a")!.position).toEqual(to);
  });

  it("reroutes the side's other ships once one of them sets a mine off", () => {
    const w = world(
      [shipUnit("lead", at(grid, 12, 10), { elements: [frigates(4)] }), shipUnit("next", from, { elements: [frigates(1)] })],
      [field(centre, 200)],
      3,
    );
    send(w, ctx, "lead", to);
    send(w, ctx, "next", to);
    runUntil(w, ctx, () => eventsOf(w, "mineStrike").length > 0);
    expect(eventsOf(w, "minefieldFound")).toEqual([{ field: "f1", side: "attacker", by: "lead", how: "strike" }]);
    expect(eventsOf(w, "rerouted").map((p) => p.unit)).toContain("next");
    expect(minDistance(unitOf(w, "next")!.orders[0]!.path)).toBeGreaterThan(1000);
  });
});

describe("mine countermeasures", () => {
  const ctx = ctxWith(null);

  it("finds a field and clears it at its sweep rate, without setting mines off", () => {
    const w = world([shipUnit("mcm", km(0), { elements: [sweepers(2)], sensors: [MINE_SONAR] })], [field(km(5))]);
    send(w, ctx, "mcm", km(5));
    runUntil(w, ctx, () => w.minefields.length === 0);
    expect(eventsOf(w, "minefieldFound")).toEqual([{ field: "f1", side: "attacker", by: "mcm", how: "sensor" }]);
    const swept = eventsOf(w, "minesSwept");
    expect(sum(swept.map((p) => p.count))).toBe(40);
    expect(swept.at(-1)).toMatchObject({ field: "f1", units: ["mcm"], left: 0 });
    // Two vessels at 72 an hour each: 40 mines in 1000 s (200 ticks) once inside.
    const first = w.events.find((e) => e.type === "minesSwept")!.tick;
    const last = w.events.filter((e) => e.type === "minesSwept").at(-1)!.tick;
    expect(last - first).toBeGreaterThanOrEqual(190);
    expect(last - first).toBeLessThanOrEqual(200);
    expect(eventsOf(w, "minefieldCleared")).toEqual([{ field: "f1", side: "defender", discovered: true }]);
    expect(eventsOf(w, "mineStrike")).toEqual([]);
  });

  it("finds a field it sails into even without a sonar, and sweeps it", () => {
    const w = world([shipUnit("mcm", km(0), { elements: [sweepers(1)] })], [field(km(5))]);
    send(w, ctx, "mcm", km(5));
    runTicks(w, [movement, mines], ctx, 100);
    expect(eventsOf(w, "minefieldFound")).toEqual([{ field: "f1", side: "attacker", by: "mcm", how: "sweeper" }]);
    expect(w.minefields[0]!.mines).toBeLessThan(40);
  });

  it("does not sweep its own side's fields", () => {
    const w = world([shipUnit("mcm", km(5), { side: "defender", elements: [sweepers(2)], sensors: [MINE_SONAR] })], [field(km(5))]);
    runTicks(w, [movement, mines], ctx, 100);
    expect(w.minefields[0]!.mines).toBe(40);
    expect(eventsOf(w, "minefieldFound")).toEqual([]);
  });
});

describe("minefields in the world", () => {
  it("are created with ids, laid in full, unknown to the enemy", () => {
    const w = world([], [field(km(5)), field(km(9), 10)]);
    expect(w.minefields.map((f) => [f.id, f.mines, f.laid, f.discovered])).toEqual([
      ["f1", 40, 40, false],
      ["f2", 10, 10, false],
    ]);
    expect(w.nextMinefieldId).toBe(3);
  });

  it("replay to the same state from the player's commands", () => {
    const ctx = ctxWith(null);
    const start = world(
      [
        shipUnit("l", km(5), { side: "defender", elements: [minelayers(1)] }),
        shipUnit("a", km(0, 1), { elements: [frigates(3)], sensors: [] }),
        shipUnit("mcm", km(0, -1), { elements: [sweepers(1)], sensors: [MINE_SONAR] }),
      ],
      [field(km(3))],
    );
    const live = cloneWorld(start);
    send(live, ctx, "l", km(6), "layMines");
    send(live, ctx, "a", km(10, 0.5));
    send(live, ctx, "mcm", km(3));
    runTicks(live, SYSTEMS, ctx, 400);
    expect(live.events.some((e) => e.type === "orderCompleted" && e.payload?.outcome === "laid")).toBe(true);
    expect(live.events.some((e) => e.type === "minesSwept")).toBe(true);

    const replay = cloneWorld(start);
    const commands = commandsFromEvents(live.events);
    for (let t = 0; t < 400; t++) {
      for (const c of commands) if (c.tick === replay.tick) applyCommand(replay, ctx, c.command);
      runTicks(replay, SYSTEMS, ctx, 1);
    }
    expect(hashState(replay)).toBe(hashState(live));
  });
});

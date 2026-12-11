import { TerrainClass } from "@whatifsim/geo/grid";
import { describe, expect, it } from "vitest";
import {
  amphibious,
  applyCommand,
  applyLosses,
  beachFor,
  cloneWorld,
  commandsFromEvents,
  createWorld,
  hashState,
  movement,
  runTicks,
  SYSTEMS,
  type Command,
  type OrderSpec,
  type SimContext,
  type System,
  type UnitSpec,
  type UnitState,
  type WorldState,
} from "../src";
import { at, cellOf, ctxWith, frigates, heavyTanks, km, landingShips, landUnit, makeGrid, OPTICS, shipUnit, squads, SURFACE_RADAR } from "./helpers";

const unitOf = (w: WorldState, id: string): UnitState | undefined => w.units.find((u) => u.id === id);
const eventsOf = (w: WorldState, type: string) => w.events.filter((e) => e.type === type).map((e) => e.payload!);
const completed = (w: WorldState, unit: string) => eventsOf(w, "orderCompleted").filter((p) => p.unit === unit);

/** Four 50 t tanks: 200 t, so 200 ticks to land or board with one landing ship. */
const troops = (id: string, extra: Partial<UnitSpec> = {}) => landUnit(id, km(0), { elements: [heavyTanks(4)], ...extra });

function order(w: WorldState, ctx: SimContext, unit: string, orders: OrderSpec[], kind: "setOrders" | "addOrders" = "setOrders"): boolean {
  return applyCommand(w, ctx, { kind, unit, orders } as Command);
}

function rejection(w: WorldState): unknown {
  return w.events.filter((e) => e.type === "commandRejected").at(-1)?.payload?.reason;
}

/** Run `systems` one tick at a time until `done` (at most `limit` ticks); returns the ticks run. */
function runUntil(w: WorldState, ctx: SimContext, done: () => boolean, systems: readonly System[] = [movement, amphibious], limit = 3000): number {
  let n = 0;
  for (; n < limit && !done(); n++) runTicks(w, systems, ctx, 1);
  expect(done()).toBe(true);
  return n;
}

/** Sea in the five westernmost columns, open land east of them; 500 m cells. */
const coast = () => makeGrid(14, 10, { terrain: (c) => (c < 5 ? TerrainClass.Water : TerrainClass.Open) });

describe("units aboard", () => {
  it("start aboard their landing ship where it is, out of the world's unit list", () => {
    const w = createWorld({ seed: 1, units: [shipUnit("s", km(3), { elements: [landingShips(1)], embarked: [troops("m", { fuelRangeKm: 400 })] })] });
    expect(w.units.map((u) => u.id)).toEqual(["s"]);
    const m = unitOf(w, "s")!.embarked[0]!;
    expect(m).toMatchObject({ id: "m", position: km(3), orders: [], fuel: 1, embarked: [] });
  });

  it("neither see, are seen nor fight until they are ashore", () => {
    const ctx = ctxWith(null);
    const w = createWorld({
      seed: 1,
      units: [
        shipUnit("s", km(0), { elements: [landingShips(1)], embarked: [troops("m", { sensors: [OPTICS] })] }),
        landUnit("d", km(1), { side: "defender", elements: [heavyTanks(3)], sensors: [OPTICS] }),
      ],
    });
    runTicks(w, SYSTEMS, ctx, 60);
    expect(w.contacts.defender).toEqual([]);
    expect(w.contacts.attacker).toEqual([]);
    expect(eventsOf(w, "losses")).toEqual([]);

    expect(order(w, ctx, "s", [{ kind: "land", to: km(0.5) }])).toBe(true);
    runUntil(w, ctx, () => unitOf(w, "m") !== undefined, SYSTEMS);
    runTicks(w, SYSTEMS, ctx, 60);
    expect(w.contacts.defender.map((c) => c.unit)).toEqual(["m"]);
    expect(eventsOf(w, "losses").some((p) => p.unit === "d")).toBe(true);
  });
});

describe("landing", () => {
  it("puts the units aboard ashore one after another, in the order they boarded, at the ship's landing rate", () => {
    const ctx = ctxWith(null);
    const w = createWorld({
      seed: 1,
      units: [shipUnit("s", km(0), { elements: [landingShips(2)], embarked: [troops("m"), landUnit("n", km(0), { elements: [{ ...squads(10), weightT: 10 }] })] })],
    });
    expect(order(w, ctx, "s", [{ kind: "land", to: km(1) }])).toBe(true);
    const ticks = runUntil(w, ctx, () => unitOf(w, "s")!.orders.length === 0);
    // 1 km at 10 m/s: 20 ticks; then 300 t at two tonnes a tick.
    expect(ticks).toBeGreaterThanOrEqual(20 + 150);
    expect(ticks).toBeLessThanOrEqual(20 + 152);
    expect(eventsOf(w, "unitLanded")).toEqual([
      { unit: "m", ship: "s", at: km(1) },
      { unit: "n", ship: "s", at: km(1) },
    ]);
    const landedAt = w.events.filter((e) => e.type === "unitLanded").map((e) => e.tick);
    expect(landedAt[1]! - landedAt[0]!).toBe(50);
    expect(completed(w, "s")).toEqual([{ unit: "s", order: "o1", remaining: 0, blocked: false, outcome: "landed", count: 2 }]);
    expect(unitOf(w, "s")!.embarked).toEqual([]);
    // Landed right where they were sent: no further orders.
    expect(unitOf(w, "m")).toMatchObject({ position: km(1), orders: [] });
  });

  it("stops on the water nearest a point ashore, lands on the beach nearest it and sends the troops on", () => {
    const grid = coast();
    const ctx = ctxWith(grid);
    const w = createWorld({ seed: 1, units: [shipUnit("s", at(grid, 1, 5), { elements: [landingShips(1)], embarked: [troops("m")] })] });
    expect(order(w, ctx, "s", [{ kind: "land", to: at(grid, 10, 6) }])).toBe(true);
    const ship = unitOf(w, "s")!;
    expect(ship.orders[0]).toMatchObject({ kind: "land", blocked: true });
    expect(cellOf(grid, ship.orders[0]!.path.at(-1)!).col).toBe(4);
    runUntil(w, ctx, () => unitOf(w, "m") !== undefined);
    expect(eventsOf(w, "routeBlocked")).toEqual([]);
    const m = unitOf(w, "m")!;
    // The ship stopped level with the point; the land within 1 km of it nearest the point is two cells in.
    expect(cellOf(grid, m.position)).toEqual({ col: 6, row: 6 });
    expect(m.orders[0]).toMatchObject({ kind: "move", to: at(grid, 10, 6) });
    runUntil(w, ctx, () => unitOf(w, "m")!.orders.length === 0);
    expect(unitOf(w, "m")!.position).toEqual(at(grid, 10, 6));
  });

  it("picks the land in reach of the ship nearest where the troops are to go", () => {
    const grid = coast();
    const ctx = ctxWith(grid);
    // Within 1 km (two cells) of the ship in column 4, row 5: land in columns 5 and 6.
    expect(cellOf(grid, beachFor(ctx, at(grid, 4, 5), at(grid, 12, 1))!)).toEqual({ col: 6, row: 5 });
    expect(cellOf(grid, beachFor(ctx, at(grid, 4, 5), at(grid, 5, 9))!)).toEqual({ col: 5, row: 6 });
    expect(beachFor(ctx, at(grid, 1, 5), at(grid, 12, 5))).toBeNull();
    // Without a grid: the point itself, when in reach.
    expect(beachFor(ctxWith(null), km(0), km(0.8))).toEqual(km(0.8));
    expect(beachFor(ctxWith(null), km(0), km(1.2))).toBeNull();
  });

  it("gives up with the troops still aboard when there is no land in reach", () => {
    const grid = coast();
    const ctx = ctxWith(grid);
    const w = createWorld({ seed: 1, units: [shipUnit("s", at(grid, 3, 5), { elements: [landingShips(1)], embarked: [troops("m")] })] });
    expect(order(w, ctx, "s", [{ kind: "land", to: at(grid, 0, 5) }])).toBe(true);
    runUntil(w, ctx, () => unitOf(w, "s")!.orders.length === 0);
    expect(completed(w, "s")).toMatchObject([{ outcome: "noBeach", count: 0 }]);
    expect(unitOf(w, "s")!.embarked.map((u) => u.id)).toEqual(["m"]);
  });

  it("takes land orders only for landing ships with troops aboard", () => {
    const ctx = ctxWith(null);
    const w = createWorld({
      seed: 1,
      units: [
        shipUnit("empty", km(0), { elements: [landingShips(1)] }),
        shipUnit("f", km(0), { elements: [frigates(1)] }),
        troops("t"),
        shipUnit("s", km(0), { elements: [landingShips(1)], embarked: [troops("m")] }),
      ],
    });
    expect(order(w, ctx, "empty", [{ kind: "land", to: km(1) }])).toBe(false);
    expect(rejection(w)).toBe("empty has no troops aboard");
    expect(order(w, ctx, "f", [{ kind: "land", to: km(1) }])).toBe(false);
    expect(rejection(w)).toBe("only landing ships and transport helicopters land troops");
    expect(order(w, ctx, "t", [{ kind: "land", to: km(1) }])).toBe(false);
    expect(rejection(w)).toBe("only landing ships and transport helicopters land troops");
    // Troops aboard take no orders of their own.
    expect(order(w, ctx, "m", [{ kind: "move", to: km(1) }])).toBe(false);
    expect(rejection(w)).toBe("m is aboard s: order s to land it first");
  });
});

describe("embarking", () => {
  it("drives to the shore by the ship and boards it at the ship's rate once in reach", () => {
    const grid = coast();
    const ctx = ctxWith(grid);
    const w = createWorld({
      seed: 1,
      units: [shipUnit("s", at(grid, 4, 5), { elements: [landingShips(1)] }), landUnit("m", at(grid, 9, 5), { elements: [heavyTanks(4)] })],
    });
    expect(order(w, ctx, "m", [{ kind: "embark", ship: "s" }])).toBe(true);
    // The route ends on the shore next to the ship.
    expect(cellOf(grid, unitOf(w, "m")!.orders[0]!.path.at(-1)!)).toEqual({ col: 5, row: 5 });
    const ticks = runUntil(w, ctx, () => unitOf(w, "m") === undefined);
    // 1.5 km at 5 m/s to come within 1 km of the ship: about 70 ticks (less: it is within reach before the route ends); 200 to board.
    expect(ticks).toBeGreaterThan(200);
    expect(ticks).toBeLessThan(200 + 80);
    expect(eventsOf(w, "routeBlocked")).toEqual([]);
    expect(completed(w, "m")).toEqual([{ unit: "m", order: "o1", remaining: 0, blocked: false, outcome: "embarked", ship: "s" }]);
    const aboard = unitOf(w, "s")!.embarked;
    expect(aboard.map((u) => u.id)).toEqual(["m"]);
    expect(aboard[0]).toMatchObject({ orders: [], position: at(grid, 4, 5) });

    // And lands again elsewhere.
    expect(order(w, ctx, "s", [{ kind: "land", to: at(grid, 6, 1) }])).toBe(true);
    runUntil(w, ctx, () => unitOf(w, "s")!.orders.length === 0);
    expect(unitOf(w, "m")).toBeDefined();
  });

  it("follows a ship that sails on, and boards where it stops", () => {
    const grid = coast();
    const ctx = ctxWith(grid);
    const w = createWorld({
      seed: 1,
      units: [shipUnit("s", at(grid, 4, 1), { elements: [landingShips(1)] }), landUnit("m", at(grid, 8, 2), { elements: [heavyTanks(1)] })],
    });
    expect(order(w, ctx, "m", [{ kind: "embark", ship: "s" }])).toBe(true);
    runTicks(w, [movement, amphibious], ctx, 2);
    expect(order(w, ctx, "s", [{ kind: "move", to: at(grid, 4, 8) }])).toBe(true);
    runUntil(w, ctx, () => unitOf(w, "m") === undefined);
    expect(unitOf(w, "s")!.position).toEqual(at(grid, 4, 8));
    expect(unitOf(w, "s")!.embarked.map((u) => u.id)).toEqual(["m"]);
  });

  it("gives up when the ship is gone or full", () => {
    const ctx = ctxWith(null);
    const w = createWorld({
      seed: 1,
      units: [
        shipUnit("s", km(0), { elements: [landingShips(1)] }),
        troops("a"),
        troops("b"),
        shipUnit("gone", km(0), { elements: [landingShips(1)] }),
        troops("c"),
      ],
    });
    // Both fit now, but only one will once the other is aboard.
    expect(order(w, ctx, "a", [{ kind: "embark", ship: "s" }])).toBe(true);
    expect(order(w, ctx, "b", [{ kind: "embark", ship: "s" }])).toBe(true);
    expect(order(w, ctx, "c", [{ kind: "embark", ship: "gone" }])).toBe(true);
    w.units = w.units.filter((u) => u.id !== "gone");
    runUntil(w, ctx, () => unitOf(w, "b")!.orders.length === 0);
    expect(completed(w, "c")).toMatchObject([{ outcome: "shipGone", ship: "gone" }]);
    expect(completed(w, "a")).toMatchObject([{ outcome: "embarked" }]);
    expect(completed(w, "b")).toMatchObject([{ outcome: "noRoom", ship: "s" }]);
    expect(unitOf(w, "b")).toBeDefined();
  });

  it("takes embark orders only for land units, as their last, on a friendly landing ship with room", () => {
    const ctx = ctxWith(null);
    const w = createWorld({
      seed: 1,
      units: [
        shipUnit("s", km(0), { elements: [landingShips(1)] }),
        shipUnit("f", km(0), { elements: [frigates(1)] }),
        shipUnit("enemy", km(0), { side: "defender", elements: [landingShips(1)] }),
        troops("t"),
        landUnit("big", km(0), { elements: [heavyTanks(7)] }),
        landUnit("light", km(0), { elements: [squads(2)] }),
      ],
    });
    const embark = (unit: string, ship: string) => order(w, ctx, unit, [{ kind: "embark", ship }]);
    expect(embark("f", "s")).toBe(false);
    expect(rejection(w)).toBe("only land units embark");
    expect(embark("t", "f")).toBe(false);
    expect(rejection(w)).toBe("f cannot carry troops");
    expect(embark("t", "enemy")).toBe(false);
    expect(rejection(w)).toBe("t can only embark on its own side's ships");
    expect(embark("t", "nope")).toBe(false);
    expect(rejection(w)).toBe('unknown ship "nope"');
    expect(embark("big", "s")).toBe(false);
    expect(rejection(w)).toBe("big (350 t) does not fit: s has room for 300 t");
    expect(embark("light", "s")).toBe(false);
    expect(rejection(w)).toBe("light's weight is not known, so it cannot be lifted");
    expect(order(w, ctx, "t", [{ kind: "embark", ship: "s" }, { kind: "move", to: km(1) }])).toBe(false);
    expect(rejection(w)).toBe("embarking has to be t's last order");
    expect(embark("t", "s")).toBe(true);
    expect(order(w, ctx, "t", [{ kind: "move", to: km(1) }], "addOrders")).toBe(false);
    expect(rejection(w)).toBe("t is to embark: no orders can follow that");
  });

  it("ends an attack on a unit that goes aboard as lost, not destroyed", () => {
    const ctx = ctxWith(null);
    const w = createWorld({
      seed: 1,
      units: [landUnit("a", km(0), { elements: [heavyTanks(1)] }), landUnit("d", km(5), { side: "defender", elements: [heavyTanks(1)] }), shipUnit("s", km(5), { side: "defender", elements: [landingShips(1)] })],
    });
    w.contacts.attacker = [{ unit: "d", position: km(5), firstSeen: 0, lastSeen: 0, inSight: true }];
    expect(order(w, ctx, "a", [{ kind: "attack", target: "d" }])).toBe(true);
    const d = unitOf(w, "d")!;
    w.units = w.units.filter((u) => u !== d);
    unitOf(w, "s")!.embarked.push(d);
    runTicks(w, [movement], ctx, 1);
    expect(completed(w, "a")).toMatchObject([{ outcome: "lost" }]);
  });
});

describe("losses aboard", () => {
  const ctx = ctxWith(null);
  const loaded = (seed: number) =>
    createWorld({ seed, units: [shipUnit("s", km(0), { elements: [landingShips(2)], embarked: [landUnit("m", km(0), { elements: [heavyTanks(6)] })] })] });

  it("go down with the ships they were on: each platform with the share of the lift lost", () => {
    const w = loaded(1);
    const ship = unitOf(w, "s")!;
    expect(applyLosses(w, ctx, ship, { shots: 1, kills: [1], by: ["x"] })).toBe(false);
    const lost = eventsOf(w, "losses").find((p) => p.unit === "m")!;
    const left = ship.embarked[0]!.elements[0]!.count;
    expect(lost).toEqual({ unit: "m", lost: { tank: 6 - left }, by: ["x"], aboard: "s" });

    // On average, half of them.
    let total = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const v = loaded(seed);
      applyLosses(v, ctx, unitOf(v, "s")!, { shots: 1, kills: [1], by: [] });
      total += 6 - (unitOf(v, "s")!.embarked[0]?.elements[0]!.count ?? 0);
    }
    expect(total / 200).toBeGreaterThan(2.7);
    expect(total / 200).toBeLessThan(3.3);
  });

  it("are all lost with the last ship", () => {
    const w = loaded(1);
    const ship = unitOf(w, "s")!;
    expect(applyLosses(w, ctx, ship, { shots: 2, kills: [2], by: ["x"] })).toBe(true);
    expect(eventsOf(w, "losses")).toEqual([
      { unit: "s", lost: { lst: 2 }, by: ["x"] },
      { unit: "m", lost: { tank: 6 }, by: ["x"], aboard: "s" },
    ]);
    expect(eventsOf(w, "unitDestroyed")).toEqual([{ unit: "m", aboard: "s" }, { unit: "s" }]);
    expect(ship.embarked).toEqual([]);
  });
});

it("replays to the same state from the player's commands", () => {
  const grid = coast();
  const ctx = ctxWith(grid);
  const start = createWorld({
    seed: 3,
    units: [
      shipUnit("s", at(grid, 2, 2), {
        elements: [landingShips(2)],
        embarked: [troops("m", { sensors: [OPTICS] }), landUnit("n", km(0), { elements: [heavyTanks(2)], sensors: [OPTICS] })],
        sensors: [SURFACE_RADAR],
      }),
      landUnit("t", at(grid, 6, 9), { elements: [heavyTanks(2)], sensors: [OPTICS] }),
      landUnit("d", at(grid, 13, 1), { side: "defender", elements: [heavyTanks(3)], sensors: [OPTICS] }),
    ],
  });
  const live = cloneWorld(start);
  expect(order(live, ctx, "s", [{ kind: "land", to: at(grid, 9, 2) }])).toBe(true);
  expect(order(live, ctx, "t", [{ kind: "embark", ship: "s" }])).toBe(true);
  runTicks(live, SYSTEMS, ctx, 600);
  expect(eventsOf(live, "unitLanded").length).toBe(2);
  expect(completed(live, "t")).toMatchObject([{ outcome: "embarked" }]);

  const replay = cloneWorld(start);
  const commands = commandsFromEvents(live.events);
  for (let t = 0; t < 600; t++) {
    for (const c of commands) if (c.tick === replay.tick) applyCommand(replay, ctx, c.command);
    runTicks(replay, SYSTEMS, ctx, 1);
  }
  expect(hashState(replay)).toBe(hashState(live));
});

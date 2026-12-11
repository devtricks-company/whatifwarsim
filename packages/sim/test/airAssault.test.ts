import { TerrainClass } from "@whatifsim/geo/grid";
import { describe, expect, it } from "vitest";
import {
  altitudeM,
  applyCommand,
  applyLosses,
  cloneWorld,
  commandsFromEvents,
  createWorld,
  distanceM,
  flight,
  hashState,
  runTicks,
  sensors,
  SYSTEMS,
  type Command,
  type OrderSpec,
  type SensorSpec,
  type SimContext,
  type UnitSpec,
  type UnitState,
  type WorldState,
} from "../src";
import { airUnit, at, ctxWith, fighters, heavyTanks, heloUnit, km, landUnit, makeGrid, riflemen } from "./helpers";

const unitOf = (w: WorldState, id: string): UnitState | undefined => w.units.find((u) => u.id === id);
const eventsOf = (w: WorldState, type: string) => w.events.filter((e) => e.type === type).map((e) => e.payload!);
const tickOf = (w: WorldState, type: string, match: (p: Record<string, unknown>) => boolean) => w.events.find((e) => e.type === type && match(e.payload!))?.tick;

/** Four squads (8 t) and two squads (4 t): 12 t, all three helicopters can lift. */
const company = () => [landUnit("i1", km(0), { elements: [riflemen(4)] }), landUnit("i2", km(0), { elements: [riflemen(2)] })];

function order(w: WorldState, ctx: SimContext, unit: string, orders: OrderSpec[]): boolean {
  return applyCommand(w, ctx, { kind: "setOrders", unit, orders } as Command);
}

function rejection(w: WorldState): unknown {
  return w.events.filter((e) => e.type === "commandRejected").at(-1)?.payload?.reason;
}

function runUntil(w: WorldState, ctx: SimContext, done: () => boolean, limit = 3000): number {
  let n = 0;
  for (; n < limit && !done(); n++) runTicks(w, SYSTEMS, ctx, 1);
  expect(done()).toBe(true);
  return n;
}

describe("helicopters", () => {
  it("fly at their own height, low enough for a hill to hide them from a radar that sees aircraft at the cruise altitude beyond it", () => {
    // A 300 m ridge halfway between a radar and two flights holding 9 km beyond it.
    const grid = makeGrid(40, 3, { elevation: (c) => (c === 20 ? 300 : 0) });
    const ctx = ctxWith(grid);
    const radar: SensorSpec = { name: "radar", rangeM: 50000, detects: ["fixed-wing", "rotary-wing"], lineOfSight: true };
    const over = at(grid, 38, 1);
    const w = createWorld({
      seed: 1,
      units: [
        landUnit("r", at(grid, 2, 1), { side: "defender", sensors: [radar], elements: [] }),
        heloUnit("h", over),
        airUnit("f", over, { elements: [fighters(2)] }),
      ],
    });
    order(w, ctx, "h", [{ kind: "patrol", to: over }]);
    order(w, ctx, "f", [{ kind: "patrol", to: over }]);
    runTicks(w, [flight, sensors], ctx, 12);
    expect(altitudeM(ctx, unitOf(w, "h")!)).toBe(50);
    expect(altitudeM(ctx, unitOf(w, "f")!)).toBe(5000);
    expect(w.contacts.defender.map((c) => c.unit)).toEqual(["f"]);
  });

  it("fly troops to a point on land, set them down there one unit after another, and fly home", () => {
    const ctx = ctxWith(null);
    const w = createWorld({ seed: 1, units: [heloUnit("h", km(0), { embarked: company() })] });
    expect(order(w, ctx, "h", [{ kind: "land", to: km(20) }])).toBe(true);
    // 20 km at 250 m a tick: 80 ticks out.
    runUntil(w, ctx, () => eventsOf(w, "unitLanded").length === 2);
    const landed = w.events.filter((e) => e.type === "unitLanded");
    expect(landed.map((e) => e.payload)).toEqual([
      { unit: "i1", ship: "h", at: km(20) },
      { unit: "i2", ship: "h", at: km(20) },
    ]);
    // Eight tonnes at a tonne a tick, then four more, once over the point.
    const over = tickOf(w, "unitLanded", (p) => p.unit === "i1")! - 8;
    expect(over).toBeGreaterThanOrEqual(80);
    expect(over).toBeLessThanOrEqual(81);
    expect(landed[1]!.tick - landed[0]!.tick).toBe(4);
    // Set down on the point itself: no further to go.
    for (const id of ["i1", "i2"]) expect(unitOf(w, id)).toMatchObject({ position: km(20), orders: [] });
    expect(eventsOf(w, "orderCompleted").find((p) => p.unit === "h")).toMatchObject({ outcome: "landed", count: 2 });
    runUntil(w, ctx, () => unitOf(w, "h")!.flight!.status === "turnaround");
    expect(unitOf(w, "h")).toMatchObject({ position: km(0), embarked: [] });
    expect(eventsOf(w, "returning").map((p) => p.reason)).toEqual(["orders"]);
  });

  it("are not sent home by empty door guns while troops are aboard or being picked up", () => {
    const ctx = ctxWith(null);
    const armed = { ...heloUnit("h", km(0)).elements![0]!, weapons: [{ weapon: "mg", count: 1, load: 0 }] };
    const w = createWorld({ seed: 1, units: [heloUnit("h", km(0), { elements: [armed], embarked: company() })] });
    order(w, ctx, "h", [{ kind: "land", to: km(5) }]);
    runUntil(w, ctx, () => eventsOf(w, "returning").length > 0);
    // It turns for home only once the last troops are down.
    expect(eventsOf(w, "returning").map((p) => p.reason)).toEqual(["weapons"]);
    expect(tickOf(w, "returning", () => true)).toBe(tickOf(w, "unitLanded", (p) => p.unit === "i2"));

    // Sent for troops with nothing more to do, it flies home with them aboard.
    const w2 = createWorld({ seed: 1, units: [heloUnit("h", km(0), { elements: [armed] }), landUnit("i", km(5), { elements: [riflemen(2)] })] });
    order(w2, ctx, "h", [{ kind: "pickup", troops: "i" }]);
    runUntil(w2, ctx, () => eventsOf(w2, "returning").length > 0);
    expect(eventsOf(w2, "returning").map((p) => p.reason)).toEqual(["orders"]);
    expect(unitOf(w2, "h")!.embarked.map((u) => u.id)).toEqual(["i"]);
  });

  it("fly to troops, follow them while they move, take them aboard and set them down where they are sent", () => {
    const ctx = ctxWith(null);
    const w = createWorld({
      seed: 1,
      units: [heloUnit("h", km(0)), landUnit("i", km(10), { elements: [riflemen(4)], maxSpeedKph: 36 })],
    });
    // The land order is accepted with no troops aboard yet: the pickup comes first.
    expect(order(w, ctx, "h", [{ kind: "pickup", troops: "i" }, { kind: "land", to: km(30) }])).toBe(true);
    expect(order(w, ctx, "i", [{ kind: "move", to: km(16) }])).toBe(true);
    runUntil(w, ctx, () => !unitOf(w, "i"));
    const picked = eventsOf(w, "orderCompleted").find((p) => p.unit === "h")!;
    expect(picked).toMatchObject({ outcome: "pickedUp", troops: "i", remaining: 1 });
    const i = unitOf(w, "h")!.embarked[0]!;
    // Caught on the move (250 m a tick against 50): its own orders are dropped.
    expect(i.orders).toEqual([]);
    expect(distanceM(i.position, km(10))).toBeGreaterThan(1000);
    expect(distanceM(i.position, km(16))).toBeGreaterThan(1000);
    // Eight tonnes at a tonne a tick, over the troops all the while.
    const over = tickOf(w, "orderCompleted", (p) => p.unit === "h")! - 8;
    expect(over).toBeGreaterThan(40);
    runUntil(w, ctx, () => eventsOf(w, "unitLanded").length === 1);
    expect(eventsOf(w, "unitLanded")).toEqual([{ unit: "i", ship: "h", at: km(30) }]);
    expect(eventsOf(w, "orderCompleted").filter((p) => p.unit === "h").map((p) => p.outcome)).toEqual(["pickedUp", "landed"]);
  });

  it("end a pickup without the troops when they are gone, or when there is no room left for them", () => {
    const ctx = ctxWith(null);
    const w = createWorld({
      seed: 1,
      units: [heloUnit("h", km(0)), landUnit("a", km(3), { elements: [riflemen(4)] }), landUnit("b", km(3), { elements: [riflemen(4)] })],
    });
    // Each fits alone (8 t of 12): the second no longer does once the first is aboard.
    expect(order(w, ctx, "h", [{ kind: "pickup", troops: "a" }, { kind: "pickup", troops: "b" }])).toBe(true);
    runUntil(w, ctx, () => unitOf(w, "h")!.orders.length === 0);
    expect(eventsOf(w, "orderCompleted").map((p) => [p.outcome, p.troops])).toEqual([
      ["pickedUp", "a"],
      ["noRoom", "b"],
    ]);
    expect(unitOf(w, "b")).toBeDefined();

    const w2 = createWorld({ seed: 1, units: [heloUnit("h", km(0)), landUnit("a", km(20), { elements: [riflemen(1)] })] });
    order(w2, ctx, "h", [{ kind: "pickup", troops: "a" }]);
    runTicks(w2, SYSTEMS, ctx, 10);
    w2.units = w2.units.filter((u) => u.id !== "a");
    runTicks(w2, SYSTEMS, ctx, 1);
    expect(eventsOf(w2, "orderCompleted")).toEqual([expect.objectContaining({ unit: "h", outcome: "troopsGone", troops: "a", remaining: 0 })]);
  });

  it("set troops down only on land, and take aboard only units whose heaviest vehicle one helicopter can lift", () => {
    const grid = makeGrid(20, 5, { terrain: (c) => (c < 5 ? TerrainClass.Water : TerrainClass.Open) });
    const ctx = ctxWith(grid);
    const w = createWorld({
      seed: 1,
      units: [
        heloUnit("h", at(grid, 10, 2), { embarked: [landUnit("i", at(grid, 10, 2), { elements: [riflemen(2)] })] }),
        heloUnit("empty", at(grid, 10, 2)),
        airUnit("f", at(grid, 10, 2), { elements: [fighters(2)] }),
        landUnit("t", at(grid, 12, 2), { elements: [heavyTanks(1)] }),
        landUnit("s", at(grid, 12, 2), { elements: [riflemen(1)] }),
        landUnit("e", at(grid, 12, 2), { side: "defender", elements: [riflemen(1)] }),
      ],
    });
    expect(order(w, ctx, "h", [{ kind: "land", to: at(grid, 2, 2) }])).toBe(false);
    expect(rejection(w)).toBe("h can only set troops down on land inside the theater");
    expect(order(w, ctx, "f", [{ kind: "land", to: at(grid, 15, 2) }])).toBe(false);
    expect(rejection(w)).toBe("only landing ships and transport helicopters land troops");
    expect(order(w, ctx, "empty", [{ kind: "land", to: at(grid, 15, 2) }])).toBe(false);
    expect(rejection(w)).toBe("empty has no troops aboard");
    expect(order(w, ctx, "empty", [{ kind: "pickup", troops: "t" }])).toBe(false);
    expect(rejection(w)).toBe("t's heaviest vehicles (50 t) are too heavy for empty to lift");
    expect(order(w, ctx, "f", [{ kind: "pickup", troops: "s" }])).toBe(false);
    expect(rejection(w)).toBe("only transport helicopters pick troops up");
    expect(order(w, ctx, "empty", [{ kind: "pickup", troops: "e" }])).toBe(false);
    expect(rejection(w)).toBe("empty can only pick up its own side's troops");
    expect(order(w, ctx, "empty", [{ kind: "pickup", troops: "f" }])).toBe(false);
    expect(rejection(w)).toBe("only land units can be picked up");
    expect(order(w, ctx, "empty", [{ kind: "pickup", troops: "i" }])).toBe(false);
    expect(rejection(w)).toBe("i is aboard h: order h to land it first");
    // Land units do not embark on helicopters: the helicopters come for them.
    expect(order(w, ctx, "s", [{ kind: "embark", ship: "empty" }])).toBe(false);
    expect(rejection(w)).toBe("empty picks troops up itself: order it to pick s up");
    // A land order may follow a pickup already queued, but not replace it.
    expect(order(w, ctx, "empty", [{ kind: "pickup", troops: "s" }])).toBe(true);
    expect(applyCommand(w, ctx, { kind: "addOrders", unit: "empty", orders: [{ kind: "land", to: at(grid, 15, 2) }] })).toBe(true);
    expect(order(w, ctx, "empty", [{ kind: "land", to: at(grid, 15, 2) }])).toBe(false);
    expect(order(w, ctx, "h", [{ kind: "land", to: at(grid, 15, 2) }])).toBe(true);
  });

  it("lose the troops aboard with them", () => {
    const ctx = ctxWith(null);
    const w = createWorld({ seed: 1, units: [heloUnit("h", km(0), { embarked: company() })] });
    order(w, ctx, "h", [{ kind: "land", to: km(20) }]);
    runTicks(w, SYSTEMS, ctx, 10);
    const h = unitOf(w, "h")!;
    expect(applyLosses(w, ctx, h, { shots: 3, kills: [3], by: ["sam"] })).toBe(true);
    expect(h.embarked).toEqual([]);
    expect(eventsOf(w, "unitDestroyed").filter((p) => p.aboard === "h").map((p) => p.unit)).toEqual(["i1", "i2"]);
  });

  it("replay exactly from the player's commands", () => {
    const ctx = ctxWith(null);
    const start = createWorld({ seed: 7, units: [heloUnit("h", km(0), { embarked: company() }), landUnit("j", km(2), { elements: [riflemen(1)] })] });
    const live = cloneWorld(start);
    order(live, ctx, "h", [{ kind: "land", to: km(10) }]);
    runTicks(live, SYSTEMS, ctx, 60);
    applyCommand(live, ctx, { kind: "addOrders", unit: "h", orders: [{ kind: "pickup", troops: "j" }, { kind: "land", to: km(6) }] });
    runTicks(live, SYSTEMS, ctx, 540);
    expect(eventsOf(live, "unitLanded").map((p) => p.unit)).toEqual(["i1", "i2", "j"]);

    const replay = cloneWorld(start);
    const commands = commandsFromEvents(live.events);
    for (let t = 0; t < 600; t++) {
      for (const c of commands) if (c.tick === replay.tick) applyCommand(replay, ctx, c.command);
      runTicks(replay, SYSTEMS, ctx, 1);
    }
    expect(hashState(replay)).toBe(hashState(live));
  });
});

import { cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo/grid";
import { describe, expect, it } from "vitest";
import {
  applyCommand,
  cloneWorld,
  commandsFromEvents,
  createWorld,
  distanceM,
  hashState,
  horizonM,
  movement,
  planRoute,
  runTicks,
  sightChance,
  SYSTEMS,
  type ElementState,
  type GeoPoint,
  type SimContext,
  type UnitSpec,
  type UnitState,
  type WorldState,
} from "../src";
import { airUnit, at, ctxWith, frigates, km, landUnit, makeGrid, RADAR, samplePath, shipUnit, SURFACE_RADAR, TEST_SUPPLY } from "./helpers";

const unitOf = (w: WorldState, id: string): UnitState => w.units.find((u) => u.id === id)!;
const onWater = (grid: TheaterGrid, p: GeoPoint) => grid.terrain[cellIndexAt(grid, p)] === TerrainClass.Water;
/** Sea everywhere except where `land` says so. */
const sea = (cols: number, rows: number, land: (col: number, row: number) => boolean = () => false) =>
  makeGrid(cols, rows, { terrain: (c, r) => (land(c, r) ? TerrainClass.Open : TerrainClass.Water) });

/** A world with one ship that has been sent to `to`. */
function sent(ctx: SimContext, ship: UnitSpec, to: GeoPoint): WorldState {
  const w = createWorld({ seed: 1, units: [ship] });
  expect(applyCommand(w, ctx, { kind: "setOrders", unit: ship.id, orders: [{ kind: "move", to }] })).toBe(true);
  return w;
}

describe("sea movement", () => {
  // A headland from the north edge down to row 14 of 20, between columns 8 and 11.
  const grid = sea(20, 20, (c, r) => c >= 8 && c <= 11 && r <= 14);
  const ctx = ctxWith(grid);

  it("keeps a ship to the water: around a headland, never across it", () => {
    const from = at(grid, 3, 5);
    const to = at(grid, 16, 5);
    const plan = planRoute(ctx, shipUnit("s", from), from, to);
    expect(plan.blocked).toBe(false);
    for (const p of samplePath(plan.path)) expect(onWater(grid, p)).toBe(true);

    const w = sent(ctx, shipUnit("s", from), to);
    runTicks(w, [movement], ctx, 2000);
    expect(unitOf(w, "s").position).toEqual(to);
    expect(w.events.map((e) => e.type)).toEqual(["command", "orderCompleted"]);
  });

  it("leaves land units to the land: the same trip is blocked for them", () => {
    const from = at(grid, 9, 2);
    expect(planRoute(ctx, landUnit("t", from), from, at(grid, 9, 18)).blocked).toBe(true);
  });

  it("sails at its own speed on any water, and in a straight line without a grid", () => {
    for (const c of [ctx, ctxWith(null)]) {
      const from = at(grid, 2, 17);
      const w = sent(c, shipUnit("s", from), at(grid, 18, 17));
      runTicks(w, [movement], c, 4); // 10 m/s for 20 s
      expect(distanceM(from, unitOf(w, "s").position)).toBeCloseTo(200, 6);
    }
  });

  it("sent onto land, stops at the closest water it can reach", () => {
    const coast = sea(20, 20, (c) => c >= 10);
    const c = ctxWith(coast);
    const w = sent(c, shipUnit("s", at(coast, 2, 10)), at(coast, 15, 10));
    const order = unitOf(w, "s").orders[0]!;
    expect(order.blocked).toBe(true);
    expect(onWater(coast, order.path[order.path.length - 1]!)).toBe(true);
    runTicks(w, [movement], c, 500);
    expect(onWater(coast, unitOf(w, "s").position)).toBe(true);
    expect(w.events.find((e) => e.type === "orderCompleted")?.payload).toMatchObject({ blocked: true });
  });

  it("puts to sea from a quay the grid calls land", () => {
    const coast = sea(20, 20, (c) => c >= 10);
    const c = ctxWith(coast);
    const quay = at(coast, 10, 10);
    const w = sent(c, shipUnit("s", quay), at(coast, 3, 10));
    runTicks(w, [movement], c, 500);
    expect(unitOf(w, "s").position).toEqual(at(coast, 3, 10));
  });

  it("keeps a ship's mast height, and counts no fuel for a ship given no fuel range", () => {
    const w = createWorld({ seed: 1, units: [shipUnit("s", km(0))] });
    expect(unitOf(w, "s")).toMatchObject({ mobility: "sea", heightM: 25, fuel: null, fuelRangeKm: null });
  });
});

describe("the horizon", () => {
  /** Two units `dKm` apart, and the chance the first spots the second. */
  const spot = (c: SimContext, observer: UnitSpec, target: UnitSpec, dKm: number, airborne = false): number => {
    const w = createWorld({ seed: 1, units: [{ ...observer, position: km(0) }, { ...target, side: "defender", position: km(dKm) }] });
    if (airborne) w.units[0]!.flight!.status = "airborne";
    return sightChance(c, w.units[0]!, w.units[1]!);
  };
  const ship = (id: string) => shipUnit(id, km(0), { sensors: [SURFACE_RADAR] });
  const ctx = ctxWith(null);

  it("is about 45 km between two 30 m masts and about 14 km between soldiers on the ground", () => {
    expect(horizonM(30, 30)).toBeCloseTo(45_152, -1);
    expect(horizonM(3, 2.5)).toBeCloseTo(13_656, -1);
  });

  it("hides a ship from another ship's radar beyond it, though the radar reaches further", () => {
    // Two 25 m masts: 41.2 km.
    expect(spot(ctx, ship("a"), ship("d"), 40)).toBeGreaterThan(0);
    expect(spot(ctx, ship("a"), ship("d"), 43)).toBe(0);
  });

  it("lets a radar on the ground see a ship only as far as its own low horizon allows", () => {
    // 3 m on shore and a 25 m mast: 27.7 km.
    const shore = landUnit("a", km(0), { sensors: [SURFACE_RADAR] });
    expect(spot(ctx, shore, ship("d"), 27)).toBeGreaterThan(0);
    expect(spot(ctx, shore, ship("d"), 29)).toBe(0);
  });

  it("lets an aircraft at altitude see ships far beyond a ship's horizon", () => {
    const patrol = airUnit("a", km(0), { sensors: [{ ...RADAR, detects: ["surface-ship"] }] });
    expect(spot(ctx, patrol, ship("d"), 48, true)).toBeGreaterThan(0);
  });

  it("is the same over a baked sea, where islands also block the view", () => {
    const open = sea(100, 4);
    const look = (grid: TheaterGrid, cols: number) => {
      const w = createWorld({ seed: 1, units: [{ ...ship("a"), position: at(grid, 1, 2) }, { ...ship("d"), side: "defender", position: at(grid, 1 + cols, 2) }] });
      return sightChance(ctxWith(grid), w.units[0]!, w.units[1]!);
    };
    // 500 m cells: 80 cells is 40 km, 86 cells 43 km.
    expect(look(open, 80)).toBeGreaterThan(0);
    expect(look(open, 86)).toBe(0);
    const island = makeGrid(100, 4, { terrain: (c) => (c === 40 ? TerrainClass.Open : TerrainClass.Water), elevation: (c) => (c === 40 ? 200 : 0) });
    expect(look(island, 60)).toBe(0);
  });
});

describe("ships in combat", () => {
  const ctx = ctxWith(null);
  /** `count` frigates whose gun carries 100 rounds. */
  const armed = (count: number): ElementState => ({ ...frigates(count), weapons: [{ weapon: "naval", count: 1, load: 100 }] });
  /** Sees ships and armour out to 60 km. */
  const lookout = { ...SURFACE_RADAR, detects: ["surface-ship" as const, "heavy-armor" as const] };
  /** Attacking frigates 10 km from a defending unit that has already been spotted. */
  const duel = (target: UnitSpec): WorldState => {
    const w = createWorld({ seed: 1, units: [shipUnit("a", km(0), { sensors: [lookout], elements: [armed(4)] }), { ...target, side: "defender", position: km(10) }] });
    w.contacts.attacker.push({ unit: target.id, position: km(10), firstSeen: 0, lastSeen: 0, inSight: true });
    return w;
  };

  it("fires the naval model's share of its rate of fire", () => {
    const w = duel(shipUnit("d", km(10), { elements: [{ ...frigates(20), weapons: [] }] }));
    runTicks(w, SYSTEMS, ctx, 1);
    // 4 guns × 4 rounds a minute × 15 s × half aimed: 2 shots in the first round.
    expect(unitOf(w, "a").elements[0]!.weapons[0]!.rounds).toBe(398);
    expect(unitOf(w, "a").firing).toEqual([{ target: "d", indirect: false }]);
  });

  it("is never suppressed, while a land unit under the same fire is", () => {
    const ship = duel(shipUnit("d", km(10), { elements: [{ ...frigates(20), weapons: [] }] }));
    const shore = duel(landUnit("d", km(10), { elements: [{ ...frigates(20), targetClass: "heavy-armor", weapons: [] }] }));
    runTicks(ship, SYSTEMS, ctx, 12);
    runTicks(shore, SYSTEMS, ctx, 12);
    expect(unitOf(ship, "d").suppression).toBe(0);
    expect(unitOf(shore, "d").suppression).toBeGreaterThan(0);
  });

  it("closes on a ship it is sent to attack and halts within range to fight", () => {
    const w = createWorld({
      seed: 1,
      units: [
        shipUnit("a", km(0), { sensors: [SURFACE_RADAR], elements: [armed(1)] }),
        // Many unarmed ships, so the fight lasts and the order is still running at the end.
        shipUnit("d", km(30), { side: "defender", elements: [{ ...frigates(50), weapons: [] }] }),
      ],
    });
    runTicks(w, SYSTEMS, ctx, 6);
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "attack", target: "d" }] })).toBe(true);
    // 18 km to close at 10 m/s: 30 min.
    runTicks(w, SYSTEMS, ctx, 400);
    expect(unitOf(w, "a").orders[0]).toMatchObject({ kind: "attack", engaged: true });
    // Standoff: 0.8 × the gun's 15 km.
    expect(distanceM(unitOf(w, "a").position, unitOf(w, "d").position)).toBeCloseTo(12_000, -2);
    expect(w.events.some((e) => e.type === "fireOpened" && e.payload?.unit === "a")).toBe(true);
  });

  it("cannot be sent on patrol: only aircraft patrol", () => {
    const w = createWorld({ seed: 1, units: [shipUnit("s", km(0))] });
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "s", orders: [{ kind: "patrol", to: km(5) }] })).toBe(false);
  });
});

describe("naval bases", () => {
  const ctx = ctxWith(null);
  const HANDOVER = TEST_SUPPLY.intervalSeconds / 5;
  /** A frigate whose gun has fired off its 20 rounds. */
  const emptyShip = () => shipUnit("s", km(0), { elements: [{ ...frigates(1), weapons: [{ weapon: "naval", count: 1, load: 20 }] }] });
  const trucks = (id: string, position: GeoPoint): UnitSpec =>
    landUnit(id, position, {
      mobility: "wheeled",
      targetClass: "light-armor",
      elements: [{ platform: "truck", name: "Truck", targetClass: "light-armor", count: 2, initial: 2, weapons: [], cargoT: 5 }],
    });
  const base = (id: string, position: GeoPoint): UnitSpec =>
    landUnit(id, position, {
      mobility: null,
      maxSpeedKph: 0,
      targetClass: "structure",
      elements: [{ platform: "berth", name: "Berth", targetClass: "structure", count: 1, initial: 1, weapons: [], cargoT: 100 }],
    });
  const empty = (w: WorldState) => {
    unitOf(w, "s").elements[0]!.weapons[0]!.rounds = 0;
    return w;
  };
  const rounds = (w: WorldState) => unitOf(w, "s").elements[0]!.weapons[0]!.rounds;

  it("rearms a ship alongside a depot or naval base, but not from supply trucks", () => {
    const fromTrucks = empty(createWorld({ seed: 1, units: [emptyShip(), trucks("t", km(0.5))] }));
    runTicks(fromTrucks, SYSTEMS, ctx, 10 * HANDOVER);
    expect(rounds(fromTrucks)).toBe(0);

    const alongside = empty(createWorld({ seed: 1, units: [emptyShip(), trucks("t", km(0.5)), base("b", km(0.8))] }));
    runTicks(alongside, SYSTEMS, ctx, HANDOVER + 1);
    expect(rounds(alongside)).toBeGreaterThan(0);
    expect(alongside.events.find((e) => e.type === "resupplyStarted")?.payload).toEqual({ unit: "s", by: "b" });
    runTicks(alongside, SYSTEMS, ctx, 60 * HANDOVER);
    expect(rounds(alongside)).toBe(20);
  });

  it("does not send the computer's supply trucks to a ship", () => {
    const w = empty(createWorld({ seed: 1, units: [{ ...emptyShip(), side: "defender" }, { ...trucks("t", km(5)), side: "defender" }] }));
    applyCommand(w, ctx, { kind: "setAi", side: "defender", enabled: true });
    runTicks(w, SYSTEMS, ctx, 20 * HANDOVER);
    expect(w.events.filter((e) => e.type === "command" && e.payload?.reason === "resupply")).toEqual([]);
  });
});

describe("replay", () => {
  it("replays a naval fight exactly from the player's commands", () => {
    const grid = sea(60, 20, (c, r) => c >= 25 && c <= 30 && r <= 12);
    const ctx = ctxWith(grid);
    const armed = (n: number): ElementState => ({ ...frigates(n), weapons: [{ weapon: "naval", count: 1, load: 100 }] });
    const start = createWorld({
      seed: 7,
      units: [
        shipUnit("a", at(grid, 5, 5), { sensors: [SURFACE_RADAR], elements: [armed(2)] }),
        shipUnit("d", at(grid, 50, 5), { side: "defender", sensors: [SURFACE_RADAR], elements: [armed(1)] }),
      ],
    });
    const live = cloneWorld(start);
    applyCommand(live, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: at(grid, 45, 5) }] });
    runTicks(live, SYSTEMS, ctx, 1500);
    expect(live.events.some((e) => e.type === "losses")).toBe(true);

    const replay = cloneWorld(start);
    const commands = commandsFromEvents(live.events);
    for (let t = 0; t < 1500; t++) {
      for (const c of commands) if (c.tick === replay.tick) applyCommand(replay, ctx, c.command);
      runTicks(replay, SYSTEMS, ctx, 1);
    }
    expect(hashState(replay)).toBe(hashState(live));
  });
});

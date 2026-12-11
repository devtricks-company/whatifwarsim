import { describe, expect, it } from "vitest";
import {
  applyCommand,
  cloneWorld,
  commandsFromEvents,
  createWorld,
  distanceM,
  hashState,
  runTicks,
  SYSTEMS,
  type ElementState,
  type SimEvent,
  type TimedCommand,
  type UnitSpec,
  type UnitState,
  type WorldState,
} from "../src";
import { TerrainClass } from "@whatifsim/geo/grid";
import {
  airUnit,
  at,
  ctxWith,
  fighters,
  guns,
  heloUnit,
  km,
  landUnit,
  makeGrid,
  missileShips,
  OPTICS,
  RADAR,
  shipUnit,
  squads,
  SURFACE_RADAR,
  sweepers,
  tanks,
  TEST_AI,
} from "./helpers";

const ctx = ctxWith(null);
/** Ticks between two reviews (60 s reviews, 5 s ticks). */
const REVIEW = TEST_AI.thinkSeconds / 5;

const unitOf = (w: WorldState, id: string): UnitState => w.units.find((u) => u.id === id)!;
/** The computer's orders, as "reason unit about". */
const aiOrders = (w: WorldState): string[] =>
  w.events
    .filter((e) => e.type === "command" && e.payload?.by === "ai")
    .map((e) => [e.payload!.reason, (e.payload!.command as { unit: string }).unit, e.payload!.about].filter(Boolean).join(" "));
const handOver = (w: WorldState, side: "attacker" | "defender" = "defender") => applyCommand(w, ctx, { kind: "setAi", side, enabled: true });

/** Tanks armed only with a machine gun (1.5 km): they must close in to hurt infantry. */
const mgTanks = (n: number): ElementState => ({ ...tanks(n), weapons: [{ weapon: "mg", count: 1 }] });
/** Infantry that cannot fire back, so tests are not decided by who wins. */
const targets = (n: number): ElementState => ({ ...squads(n), weapons: [] });
const trucks = (n: number): ElementState => ({ platform: "truck", name: "Truck", targetClass: "light-armor", count: n, initial: n, weapons: [], cargoT: 5 });
const depotAt = (id: string, position = km(8)): UnitSpec =>
  landUnit(id, position, {
    side: "defender",
    mobility: null,
    maxSpeedKph: 0,
    targetClass: "structure",
    elements: [{ platform: "site", name: "Site", targetClass: "structure", count: 1, initial: 1, weapons: [], cargoT: 100 }],
  });
const defender = (id: string, position: ReturnType<typeof km>, extra: Partial<UnitSpec> = {}): UnitSpec =>
  landUnit(id, position, { side: "defender", elements: [mgTanks(4)], sensors: [OPTICS], ...extra });

function runUntil(w: WorldState, done: () => boolean, limit = 3000): void {
  for (let i = 0; i < limit && !done(); i++) runTicks(w, SYSTEMS, ctx, 1);
  expect(done()).toBe(true);
}

describe("handing a side to the computer", () => {
  it("is a logged command; the computer gives each unit a post where it stands or is headed", () => {
    const w = createWorld({ seed: 1, units: [defender("d1", km(0)), defender("d2", km(1)), landUnit("a", km(20), { elements: [tanks(1)] })] });
    applyCommand(w, ctx, { kind: "setOrders", unit: "d2", orders: [{ kind: "move", to: km(2) }] });
    expect(handOver(w)).toBe(true);
    expect(w.ai.defender).toEqual({ doctrine: TEST_AI, posts: {}, nextThink: 0 });
    runTicks(w, SYSTEMS, ctx, 1);
    expect(w.ai.defender!.posts).toEqual({ d1: km(0), d2: km(2) });
    expect(w.ai.defender!.nextThink).toBe(REVIEW);
    expect(w.ai.attacker).toBeNull();

    expect(applyCommand(w, ctx, { kind: "setAi", side: "defender", enabled: false })).toBe(true);
    expect(w.ai.defender).toBeNull();
    expect(applyCommand(w, ctx, { kind: "setAi", side: "nobody" as "defender", enabled: true })).toBe(false);
    expect(w.events.at(-1)).toMatchObject({ type: "commandRejected", payload: { reason: 'unknown side "nobody"' } });
  });
});

describe("basic defence", () => {
  it("goes after an enemy it sees near its post that it cannot reach from there, and fires once in reach", () => {
    const w = createWorld({ seed: 3, units: [defender("d", km(0)), landUnit("a", km(2.5), { elements: [targets(4)], targetClass: "infantry" })] });
    handOver(w);
    runUntil(w, () => aiOrders(w).length > 0);
    expect(aiOrders(w)).toEqual(["engage d a"]);
    expect(unitOf(w, "d").orders).toMatchObject([{ kind: "attack", target: "a" }]);
    runUntil(w, () => unitOf(w, "d").firing.length > 0);
    expect(distanceM(unitOf(w, "d").position, km(2.5))).toBeLessThanOrEqual(1500);
  });

  it("leaves alone enemies it sees outside its zone", () => {
    const w = createWorld({ seed: 3, units: [defender("d", km(0)), landUnit("a", km(3.6), { elements: [targets(4)], targetClass: "infantry" })] });
    handOver(w);
    runTicks(w, SYSTEMS, ctx, 20 * REVIEW);
    // 3.6 km from its post: in sight, but outside the 3 km zone.
    expect(w.events.some((e) => e.type === "contactGained" && e.payload?.unit === "a")).toBe(true);
    expect(aiOrders(w)).toEqual([]);
  });

  it("keeps artillery where it is, firing", () => {
    const w = createWorld({
      seed: 3,
      units: [defender("g", km(0), { elements: [guns(2), mgTanks(2)] }), landUnit("a", km(2), { elements: [targets(4)], targetClass: "infantry" })],
    });
    handOver(w);
    runTicks(w, SYSTEMS, ctx, 20 * REVIEW);
    // In its zone and beyond its machine guns, but a unit with guns does not move out.
    expect(w.events.some((e) => e.type === "contactGained" && e.payload?.unit === "a")).toBe(true);
    expect(aiOrders(w)).toEqual([]);
    expect(unitOf(w, "g").position).toEqual(km(0));
  });

  it("keeps a coastal missile battery where it is, firing", () => {
    const launchers: ElementState = { platform: "launcher", name: "Launcher", targetClass: "soft-vehicle", count: 2, initial: 2, weapons: [{ weapon: "asm", count: 2, load: 1 }] };
    const w = createWorld({
      seed: 3,
      units: [
        defender("c", km(0), { elements: [launchers, mgTanks(1)], sensors: [SURFACE_RADAR] }),
        shipUnit("a", km(2.5), { elements: [{ platform: "hulk", name: "Hulk", targetClass: "surface-ship", count: 2, initial: 2, weapons: [] }] }),
      ],
    });
    handOver(w);
    runTicks(w, SYSTEMS, ctx, 5 * REVIEW);
    // An enemy ship in its zone that its missiles can hurt: it fires, but is never sent after it.
    expect(w.events.some((e) => e.type === "missilesLaunched" && e.payload?.unit === "c")).toBe(true);
    expect(aiOrders(w)).toEqual([]);
    expect(unitOf(w, "c").position).toEqual(km(0));
  });

  it("breaks off an attack on an enemy that has gone too far from its post, and goes back", () => {
    const w = createWorld({ seed: 1, units: [defender("d", km(0)), landUnit("a", km(5.5), { elements: [targets(4)], targetClass: "infantry" })] });
    handOver(w);
    runTicks(w, SYSTEMS, ctx, 1);
    // The player sends it after an enemy reported 5.5 km out: beyond the 5 km leash.
    w.contacts.defender = [{ unit: "a", position: km(5.5), firstSeen: 0, lastSeen: 0, inSight: false }];
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "d", orders: [{ kind: "attack", target: "a" }] })).toBe(true);
    runTicks(w, SYSTEMS, ctx, REVIEW);
    expect(aiOrders(w)).toEqual(["breakOff d a"]);
    expect(unitOf(w, "d").orders).toMatchObject([{ kind: "move", to: km(0) }]);
    runUntil(w, () => unitOf(w, "d").orders.length === 0);
    expect(distanceM(unitOf(w, "d").position, km(0))).toBeLessThan(1);
  });

  it("pulls broken units back to the nearest depot, once", () => {
    const w = createWorld({ seed: 1, units: [defender("d", km(0)), depotAt("dep", km(3)), depotAt("far", km(-6))] });
    unitOf(w, "d").broken = true;
    handOver(w);
    runTicks(w, SYSTEMS, ctx, 30 * REVIEW);
    expect(aiOrders(w)).toEqual(["withdraw d dep"]);
    expect(distanceM(unitOf(w, "d").position, km(3))).toBeLessThan(1);
    expect(w.ai.defender!.posts.d).toEqual(km(3));
  });

  it("sends a supply unit to a unit running short, then back to its post once everyone near it is full", () => {
    const w = createWorld({
      seed: 1,
      units: [defender("d", km(0), { elements: [{ ...mgTanks(2), weapons: [{ weapon: "mg", count: 1, load: 30 }] }] }), defender("s", km(4), { elements: [trucks(2)], sensors: [] })],
    });
    unitOf(w, "d").elements[0]!.weapons[0]!.rounds = 0;
    handOver(w);
    runTicks(w, SYSTEMS, ctx, 1);
    expect(aiOrders(w)).toEqual(["resupply s d"]);
    // It stops half its reach (1 km) short of the unit.
    const to = unitOf(w, "s").orders[0]!.to;
    expect(distanceM(to, km(0))).toBeCloseTo(500, 0);
    runUntil(w, () => unitOf(w, "d").elements[0]!.weapons[0]!.rounds === 60);
    runUntil(w, () => aiOrders(w).length === 2);
    expect(aiOrders(w)).toEqual(["resupply s d", "return s"]);
    runUntil(w, () => unitOf(w, "s").orders.length === 0);
    expect(distanceM(unitOf(w, "s").position, km(4))).toBeLessThan(1);
  });

  it("sends a supply unit low on cargo to reload at a depot, and back once full", () => {
    const w = createWorld({ seed: 1, units: [defender("s", km(4), { elements: [trucks(2)], sensors: [] }), depotAt("dep", km(8))] });
    unitOf(w, "s").cargo = 1;
    handOver(w);
    runUntil(w, () => aiOrders(w).length === 2, 5000);
    expect(aiOrders(w)).toEqual(["reload s dep", "return s"]);
    expect(unitOf(w, "s").cargo).toBe(10);
    expect(unitOf(w, "dep").cargo).toBeCloseTo(91, 9);
  });

  it("does not send supplies where a source already reaches, nor two supply units to one unit", () => {
    const short = { ...mgTanks(2), weapons: [{ weapon: "mg", count: 1, load: 30 }] };
    const w = createWorld({
      seed: 1,
      units: [
        defender("d1", km(0), { elements: [short] }),
        defender("d2", km(10), { elements: [short] }),
        defender("s1", km(4), { elements: [trucks(2)], sensors: [] }),
        defender("s2", km(5), { elements: [trucks(2)], sensors: [] }),
        defender("s3", km(10.5), { elements: [trucks(2)], sensors: [] }),
      ],
    });
    for (const id of ["d1", "d2"]) unitOf(w, id).elements[0]!.weapons[0]!.rounds = 0;
    handOver(w);
    runTicks(w, SYSTEMS, ctx, 1);
    // d2 already has s3 beside it; d1 gets the nearer of the other two.
    expect(aiOrders(w)).toEqual(["resupply s1 d1"]);
  });

  it("leaves transport helicopters at their base: it plans no air assaults", () => {
    const base = km(-60);
    const w = createWorld({
      seed: 1,
      units: [heloUnit("h", base, { side: "defender" }), airUnit("f", base, { side: "defender", elements: [fighters(2)] }), defender("d", km(0))],
    });
    handOver(w);
    runTicks(w, SYSTEMS, ctx, 3 * REVIEW);
    expect(aiOrders(w)).toEqual(["patrol f"]);
    expect(unitOf(w, "h").orders).toEqual([]);
  });

  it("sends idle flights back on patrol over their post", () => {
    const base = km(-60);
    const w = createWorld({ seed: 1, units: [airUnit("f", base, { side: "defender", elements: [fighters(2)], sensors: [RADAR] }), defender("d", km(0))] });
    handOver(w);
    runTicks(w, SYSTEMS, ctx, 1);
    // No patrol to keep: it patrols over the middle of the side's land posts.
    expect(aiOrders(w)).toEqual(["patrol f"]);
    expect(unitOf(w, "f").orders).toMatchObject([{ kind: "patrol", to: km(0) }]);
  });

  it("replays exactly from the player's commands alone, and from a snapshot", () => {
    const start = () =>
      createWorld({
        seed: 21,
        units: [
          defender("d1", km(0)),
          defender("d2", km(0, 1)),
          defender("s", km(-3), { elements: [trucks(2)], sensors: [] }),
          depotAt("dep", km(-6)),
          landUnit("a", km(6), { elements: [tanks(6)], sensors: [OPTICS] }),
          landUnit("i", km(6, 1), { elements: [squads(6)], targetClass: "infantry", mobility: "foot", sensors: [OPTICS] }),
        ],
      });
    const commands: TimedCommand[] = [
      { tick: 0, command: { kind: "setAi", side: "defender", enabled: true } },
      { tick: 0, command: { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: km(1) }] } },
      { tick: 0, command: { kind: "setOrders", unit: "i", orders: [{ kind: "move", to: km(1, 1) }] } },
    ];
    const run = (w: WorldState, until: number, cmds: readonly TimedCommand[]) => {
      while (w.tick < until) {
        for (const c of cmds) if (c.tick === w.tick) applyCommand(w, ctx, c.command);
        runTicks(w, SYSTEMS, ctx, 1);
      }
    };
    const a = start();
    run(a, 1500, commands);
    expect(aiOrders(a).length).toBeGreaterThan(0);
    expect(a.events.some((e: SimEvent) => e.type === "losses")).toBe(true);
    expect(commandsFromEvents(a.events)).toEqual(commands);
    const replay = start();
    run(replay, 1500, commandsFromEvents(a.events));
    expect(hashState(replay)).toBe(hashState(a));
    const half = start();
    run(half, 700, commands);
    const resumed = cloneWorld(half);
    run(resumed, 1500, commands);
    expect(hashState(resumed)).toBe(hashState(a));
  });
});

describe("basic defence at sea", () => {
  /** A defender ship with four anti-ship missiles, all fired. */
  const emptyShip = (id: string, position: ReturnType<typeof km>, extra: Partial<UnitSpec> = {}): UnitSpec =>
    shipUnit(id, position, { side: "defender", elements: [missileShips(1)], ...extra });
  const fire = (w: WorldState, id: string) => {
    for (const m of unitOf(w, id).elements[0]!.weapons) m.rounds = 0;
  };

  it("sends a ship short of ammunition to the nearest harbour, keeps it there until it is full, then sends it back to its post", () => {
    const w = createWorld({ seed: 1, units: [emptyShip("s", km(0)), depotAt("base", km(8))] });
    fire(w, "s");
    handOver(w);
    runUntil(w, () => aiOrders(w).length === 2);
    expect(aiOrders(w)).toEqual(["rearm s base", "return s"]);
    // Full when it is sent back, and not before.
    expect(unitOf(w, "s").elements[0]!.weapons[0]!.rounds).toBe(4);
    expect(eventsBefore(w, "resupplied", "command").map((p) => p.unit)).toEqual(["s"]);
    runUntil(w, () => distanceM(unitOf(w, "s").position, km(0)) < 1);
  });

  it("sails to a naval base on the coast, not to a nearer depot inland, and pulls broken ships back to it", () => {
    // Sea in the five westernmost columns; 500 m cells, so the inland depot is 2.5 km from the water and out of the supply range.
    const grid = makeGrid(20, 20, { terrain: (c) => (c < 5 ? TerrainClass.Water : TerrainClass.Open) });
    const sea = ctxWith(grid);
    const w = createWorld({
      seed: 1,
      units: [
        emptyShip("s", at(grid, 3, 2)),
        emptyShip("b", at(grid, 2, 3)),
        depotAt("inland", at(grid, 9, 2)),
        depotAt("naval", at(grid, 5, 15)),
      ],
    });
    fire(w, "s");
    unitOf(w, "b").broken = true;
    applyCommand(w, sea, { kind: "setAi", side: "defender", enabled: true });
    runTicks(w, SYSTEMS, sea, 1);
    expect(aiOrders(w)).toEqual(["rearm s naval", "withdraw b naval"]);
    // Both to the water by the base.
    expect(unitOf(w, "s").orders[0]).toMatchObject({ to: at(grid, 4, 15), blocked: false });
    expect(unitOf(w, "b").orders[0]).toMatchObject({ to: at(grid, 4, 15), blocked: false });
    expect(w.ai.defender!.posts.b).toEqual(at(grid, 4, 15));
  });

  it("sends a minesweeper into an enemy minefield its side has found near its post, and keeps it there until the field is clear", () => {
    const w = createWorld({
      seed: 1,
      units: [shipUnit("m", km(0), { side: "defender", elements: [sweepers(1)] }), shipUnit("far", km(0, 20), { side: "defender", elements: [sweepers(1)] })],
      minefields: [{ side: "attacker", weapon: "mine", position: km(2.5), radiusM: 1000, mines: 6 }],
    });
    handOver(w);
    runTicks(w, SYSTEMS, ctx, REVIEW);
    // Not yet found: nothing to do.
    expect(aiOrders(w)).toEqual([]);
    w.minefields[0]!.discovered = true;
    runUntil(w, () => w.minefields.length === 0);
    // Only the sweeper whose post the field is near; once in the field it stays there, sweeping.
    expect(aiOrders(w)).toEqual(["sweep m"]);
    runUntil(w, () => aiOrders(w).length === 2);
    expect(aiOrders(w)).toEqual(["sweep m", "return m"]);
  });
});

/** Payloads of the events of `type` logged before the last event of type `before`. */
function eventsBefore(w: WorldState, type: string, before: string): Record<string, unknown>[] {
  const last = w.events.map((e) => e.type).lastIndexOf(before);
  return w.events.slice(0, last).filter((e) => e.type === type).map((e) => e.payload!);
}

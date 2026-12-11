import { describe, expect, it } from "vitest";
import {
  applyCommand,
  cloneWorld,
  combat,
  commandsFromEvents,
  createWorld,
  distanceM,
  hashState,
  horizonM,
  missiles,
  movement,
  runTicks,
  secondsInBand,
  seesMissile,
  SYSTEMS,
  type ElementState,
  type MissileState,
  type SimContext,
  type UnitSpec,
  type UnitState,
  type WorldState,
} from "../src";
import { ctxWith, km, landUnit, MISSILE_RADAR, missileShips, shipUnit, SURFACE_RADAR, TEST_WEAPONS } from "./helpers";

const unitOf = (w: WorldState, id: string): UnitState | undefined => w.units.find((u) => u.id === id);
const eventsOf = (w: WorldState, type: string) => w.events.filter((e) => e.type === type).map((e) => e.payload);

/** `count` ships with no weapons of their own. */
const hulks = (count: number): ElementState => ({ platform: "hulk", name: "Hulk", targetClass: "surface-ship", count, initial: count, weapons: [] });

/** One interceptor launcher on each of `count` ships, with `load` shots each. */
const escorts = (count: number, load = 10): ElementState => ({
  platform: "escort",
  name: "Escort",
  targetClass: "surface-ship",
  count,
  initial: count,
  weapons: [{ weapon: "interceptor", count: 1, load }],
});

/** A world where the attacker sees `target` (and only it) from the start, as if another unit had spotted it. */
function spotted(units: UnitSpec[], target = "b"): WorldState {
  const w = createWorld({ seed: 7, units });
  const t = w.units.find((u) => u.id === target)!;
  w.contacts.attacker = [{ unit: target, position: { ...t.position }, firstSeen: 0, lastSeen: 0, inSight: true }];
  return w;
}

/** The test rules with the missile's pk against ships set to `pk`. */
function withMissilePk(pk: number): SimContext {
  const ctx = ctxWith(null);
  return { ...ctx, weapons: { ...TEST_WEAPONS, asm: { ...TEST_WEAPONS.asm!, pk: { "surface-ship": pk } } } };
}

describe("launching missiles", () => {
  it("fires a salvo from each ship at a target its side sees, beyond its own horizon, then holds fire while it flies", () => {
    const ctx = ctxWith(null);
    // 80 km apart: far past the 41 km two 25 m masts see each other at, and the shooters have no sensors at all.
    expect(horizonM(25, 25)).toBeLessThan(42_000);
    const w = spotted([shipUnit("a", km(0), { elements: [missileShips(2)] }), shipUnit("b", km(80), { side: "defender", elements: [hulks(1)] })]);

    runTicks(w, [combat], ctx, 1);
    expect(w.missiles).toEqual<MissileState[]>([
      { id: "m1", side: "attacker", weapon: "asm", shooter: "a", target: "b", position: km(0), fired: 4, count: 4, flownM: 0, spotted: false },
    ]);
    expect(unitOf(w, "a")!.elements[0]!.weapons[0]!.rounds).toBe(4);
    expect(eventsOf(w, "missilesLaunched")).toEqual([{ unit: "a", target: "b", missile: "m1", weapon: "asm", count: 4 }]);
    // No fire line: the salvo itself shows the shot.
    expect(unitOf(w, "a")!.firing).toEqual([]);

    // Shoot, look, shoot: nothing more while the salvo is on its way...
    runTicks(w, [combat], ctx, 6);
    expect(w.missiles.map((m) => m.id)).toEqual(["m1"]);
    // ...and the next salvo once it is over.
    w.missiles = [];
    runTicks(w, [combat], ctx, 3);
    expect(w.missiles.map((m) => [m.id, m.count])).toEqual([["m2", 4]]);
    expect(unitOf(w, "a")!.elements[0]!.weapons[0]!.rounds).toBe(0);
  });

  it("fires from a land launcher only at a halt, while a ship fires under way", () => {
    const ctx = ctxWith(null);
    const launchers: ElementState = { ...missileShips(1), platform: "launcher", targetClass: "soft-vehicle" };
    const w = spotted([
      landUnit("a", km(0), { elements: [launchers] }),
      shipUnit("s", km(0, 1), { elements: [missileShips(1)] }),
      shipUnit("b", km(40), { side: "defender", elements: [hulks(1)] }),
    ]);
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: km(0, -5) }] })).toBe(true);
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "s", orders: [{ kind: "move", to: km(0, 5) }] })).toBe(true);
    runTicks(w, [movement, combat], ctx, 1);
    expect(eventsOf(w, "missilesLaunched").map((p) => p!.unit)).toEqual(["s"]);
    // Halted, it fires.
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [] })).toBe(true);
    runTicks(w, [movement, combat], ctx, 3);
    expect(eventsOf(w, "missilesLaunched").map((p) => p!.unit)).toEqual(["s", "a"]);
  });

  it("fires only at targets its missiles can hurt, within their range", () => {
    const ctx = ctxWith(null);
    // A tank company is no target for an anti-ship missile; a ship 120 km away is out of its 100 km range.
    const w = spotted([
      shipUnit("a", km(0), { elements: [missileShips(1)] }),
      landUnit("b", km(10), { side: "defender" }),
      shipUnit("c", km(120), { side: "defender", elements: [hulks(1)] }),
    ]);
    w.contacts.attacker.push({ unit: "c", position: km(120), firstSeen: 0, lastSeen: 0, inSight: true });
    runTicks(w, [combat], ctx, 3);
    expect(w.missiles).toEqual([]);
  });
});

describe("missiles in flight", () => {
  it("fly at their speed, home on the target and hit with their pk", () => {
    const ctx = withMissilePk(1);
    const w = spotted([shipUnit("a", km(0), { elements: [missileShips(1)] }), shipUnit("b", km(10), { side: "defender", elements: [hulks(3)] })]);
    runTicks(w, [combat], ctx, 1);
    expect(w.missiles[0]!.count).toBe(2);

    runTicks(w, [missiles], ctx, 1);
    expect(distanceM(km(0), w.missiles[0]!.position)).toBeCloseTo(1250, 3);
    expect(w.missiles[0]!.flownM).toBeCloseTo(1250, 3);
    // The target turns away north; the salvo follows it (9.25 km to go: 7.4 ticks).
    unitOf(w, "b")!.position = km(10, 3);
    runTicks(w, [missiles], ctx, 7);
    expect(distanceM(w.missiles[0]!.position, km(10, 3))).toBeCloseTo(9250 - 7 * 1250, 0);
    runTicks(w, [missiles], ctx, 1);
    expect(w.missiles).toEqual([]);
    expect(eventsOf(w, "missilesArrived")).toEqual([{ missile: "m1", unit: "a", target: "b", count: 2, hits: 2 }]);
    expect(eventsOf(w, "losses")).toEqual([{ unit: "b", lost: { hulk: 2 }, by: ["a"] }]);
    expect(unitOf(w, "b")!.elements[0]!.count).toBe(1);
    // A ship is not suppressed by the hits.
    expect(unitOf(w, "b")!.suppression).toBe(0);
  });

  it("sink a ship that has nothing left, taking it out of the world", () => {
    const ctx = withMissilePk(1);
    const w = spotted([shipUnit("a", km(0), { elements: [missileShips(1)] }), shipUnit("b", km(5), { side: "defender", elements: [hulks(1)] })]);
    runTicks(w, [combat, missiles], ctx, 6);
    expect(unitOf(w, "b")).toBeUndefined();
    expect(w.contacts.attacker).toEqual([]);
    expect(eventsOf(w, "unitDestroyed")).toEqual([{ unit: "b" }]);
  });

  it("are lost when the target is gone, or when they have flown their range", () => {
    const ctx = ctxWith(null);
    const w = spotted([shipUnit("a", km(0), { elements: [missileShips(1)] }), shipUnit("b", km(50), { side: "defender", elements: [hulks(1)] })]);
    runTicks(w, [combat], ctx, 1);
    w.units = w.units.filter((u) => u.id !== "b");
    runTicks(w, [missiles], ctx, 1);
    expect(w.missiles).toEqual([]);
    expect(eventsOf(w, "missilesLost")).toEqual([{ missile: "m1", unit: "a", target: "b", count: 2, reason: "target" }]);

    const v = spotted([shipUnit("a", km(0), { elements: [missileShips(1)] }), shipUnit("b", km(50), { side: "defender", elements: [hulks(1)] })]);
    runTicks(v, [combat], ctx, 1);
    // 500 m of fuel left, with 50 km to go.
    v.missiles[0]!.flownM = 99_500;
    runTicks(v, [missiles], ctx, 1);
    expect(v.missiles).toEqual([]);
    expect(eventsOf(v, "missilesLost")).toEqual([{ missile: "m1", unit: "a", target: "b", count: 2, reason: "range" }]);
    expect(unitOf(v, "b")!.elements[0]!.count).toBe(1);
  });
});

describe("shooting missiles down", () => {
  it("is done by a ship whose radar sees the salvo, once it is in its weapon's range, and stops when none are left", () => {
    const ctx = withMissilePk(1);
    const w = spotted([
      shipUnit("a", km(0), { elements: [missileShips(1)] }),
      shipUnit("b", km(30), { side: "defender", sensors: [MISSILE_RADAR], elements: [hulks(1), escorts(1)] }),
    ]);
    runTicks(w, [combat], ctx, 1);
    // 30 km out, the sea-skimmer is under b's horizon (29.8 km for a 25 m mast and a 5 m missile).
    expect(horizonM(25, 5)).toBeGreaterThan(29_000);
    expect(horizonM(25, 5)).toBeLessThan(30_000);
    runTicks(w, [missiles], ctx, 1);
    expect(eventsOf(w, "missilesSpotted")).toEqual([{ missile: "m1", unit: "a", target: "b", side: "defender", count: 2 }]);
    expect(w.missiles[0]!.spotted).toBe(true);

    runTicks(w, [missiles], ctx, 30);
    expect(w.missiles).toEqual([]);
    expect(eventsOf(w, "missilesShotDown")).toEqual([{ missile: "m1", unit: "a", target: "b", count: 2, left: 0, by: ["b"] }]);
    expect(eventsOf(w, "missilesArrived")).toEqual([]);
    expect(unitOf(w, "b")!.elements[0]!.count).toBe(1);
    // Two shots for two missiles: the rest stay in the launcher.
    expect(unitOf(w, "b")!.elements[1]!.weapons[0]!.rounds).toBe(8);
  });

  it("is done by escorts and by SAM sites ashore that the salvo flies past, not only by its target", () => {
    const ctx = withMissilePk(1);
    const w = spotted([
      shipUnit("a", km(0), { elements: [missileShips(1)] }),
      shipUnit("b", km(30), { side: "defender", elements: [hulks(1)] }),
      shipUnit("c", km(25, 3), { side: "defender", sensors: [MISSILE_RADAR], elements: [escorts(1)] }),
    ]);
    runTicks(w, [combat], ctx, 1);
    runTicks(w, [missiles], ctx, 40);
    const shotDown = eventsOf(w, "missilesShotDown");
    expect(shotDown.reduce((n, p) => n + Number(p!.count), 0)).toBe(2);
    for (const p of shotDown) expect(p!.by).toEqual(["c"]);
    expect(w.missiles).toEqual([]);
    expect(unitOf(w, "b")!.elements[0]!.count).toBe(1);
  });

  it("needs a sensor that sees missiles: a surface radar does not", () => {
    const ctx = withMissilePk(1);
    const w = spotted([
      shipUnit("a", km(0), { elements: [missileShips(1)] }),
      shipUnit("b", km(20), { side: "defender", sensors: [SURFACE_RADAR], elements: [hulks(1), escorts(1)] }),
    ]);
    runTicks(w, [combat, missiles], ctx, 20);
    expect(eventsOf(w, "missilesShotDown")).toEqual([]);
    expect(eventsOf(w, "missilesSpotted")).toEqual([]);
    expect(eventsOf(w, "missilesArrived")).toEqual([{ missile: "m1", unit: "a", target: "b", count: 2, hits: 2 }]);
  });
});

describe("seeing a missile", () => {
  const ctx = ctxWith(null);
  const ship = (sensors = [MISSILE_RADAR]): UnitState => createWorld({ seed: 1, units: [shipUnit("s", km(0), { sensors })] }).units[0]!;
  const skimmer = TEST_WEAPONS.asm!.missile!;
  const missileAt = (xKm: number, heightM = skimmer.heightM) => ({ position: km(xKm), flight: null, heightM });

  it("stops at the radar horizon for a sea-skimmer, and reaches further for one flying higher", () => {
    expect(seesMissile(ctx, ship(), missileAt(29), skimmer)).toBe(true);
    expect(seesMissile(ctx, ship(), missileAt(31), skimmer)).toBe(false);
    expect(seesMissile(ctx, ship(), missileAt(31, 100), { ...skimmer, heightM: 100 })).toBe(true);
  });

  it("is cut short by the missile's small signature", () => {
    // A 40 km radar sees a low-signature missile at 24 km.
    const short = { ...MISSILE_RADAR, rangeM: 40_000 };
    expect(seesMissile(ctx, ship([short]), missileAt(23), skimmer)).toBe(true);
    expect(seesMissile(ctx, ship([short]), missileAt(25), skimmer)).toBe(false);
  });
});

describe("time in a weapon's range band", () => {
  it("is the share of the stretch the distance spends between the band's ends", () => {
    expect(secondsInBand(30, 25, 0, 20, 5)).toBe(0);
    expect(secondsInBand(22, 17, 0, 20, 5)).toBeCloseTo(3, 9);
    expect(secondsInBand(17, 22, 0, 20, 5)).toBeCloseTo(3, 9);
    expect(secondsInBand(1, 0, 0, 2, 5)).toBe(5);
    expect(secondsInBand(3, 1, 2, 20, 4)).toBeCloseTo(2, 9);
    expect(secondsInBand(10, 10, 2, 20, 5)).toBe(5);
    expect(secondsInBand(10, 10, 12, 20, 5)).toBe(0);
  });
});

describe("a missile exchange", () => {
  /** Two missile ships with escorts against one, each side with its own radar, 40 km apart. */
  function exchange(): { ctx: SimContext; world: WorldState } {
    const ctx = { ...ctxWith(null), weapons: { ...TEST_WEAPONS, interceptor: { ...TEST_WEAPONS.interceptor!, ratePerMin: 4, pk: { missile: 0.4 } } } };
    const sensors = [MISSILE_RADAR, SURFACE_RADAR];
    const world = createWorld({
      seed: 11,
      units: [
        shipUnit("a", km(0), { sensors, elements: [missileShips(2), escorts(2)] }),
        shipUnit("d", km(40), { side: "defender", sensors, elements: [missileShips(1), escorts(1)] }),
      ],
    });
    return { ctx, world };
  }

  it("has both sides fire, shoot down some of what comes at them and take hits", () => {
    const { ctx, world } = exchange();
    runTicks(world, SYSTEMS, ctx, 400);
    const launched = eventsOf(world, "missilesLaunched").map((p) => p!.unit);
    expect(launched).toContain("a");
    expect(launched).toContain("d");
    expect(eventsOf(world, "missilesShotDown").length).toBeGreaterThan(0);
    expect(eventsOf(world, "missilesArrived").length).toBeGreaterThan(0);
    expect(eventsOf(world, "losses").length).toBeGreaterThan(0);
  });

  it("replays to the same state from the player's commands", () => {
    const { ctx, world: start } = exchange();
    const live = cloneWorld(start);
    applyCommand(live, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: km(20) }] });
    runTicks(live, SYSTEMS, ctx, 400);
    expect(live.events.some((e) => e.type === "missilesArrived")).toBe(true);

    const replay = cloneWorld(start);
    const commands = commandsFromEvents(live.events);
    for (let t = 0; t < 400; t++) {
      for (const c of commands) if (c.tick === replay.tick) applyCommand(replay, ctx, c.command);
      runTicks(replay, SYSTEMS, ctx, 1);
    }
    expect(hashState(replay)).toBe(hashState(live));
  });
});

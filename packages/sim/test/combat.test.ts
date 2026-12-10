import { TerrainClass } from "@whatifsim/geo/grid";
import { describe, expect, it } from "vitest";
import {
  applyCommand,
  attackRangeM,
  cloneWorld,
  combat,
  commandsFromEvents,
  createWorld,
  distanceM,
  hashState,
  movement,
  runTicks,
  strength,
  SYSTEMS,
  type Command,
  type ElementState,
  type SideId,
  type UnitSpec,
  type WorldState,
} from "../src";
import { at, ctxWith, guns, landUnit, live, makeGrid, OPTICS, squads, tanks, TEST_COMBAT } from "./helpers";

const grid = makeGrid(60, 5);
const ctx = ctxWith(grid);
/** Ticks per combat round (15 s rounds, 5 s ticks). */
const ROUND = TEST_COMBAT.intervalSeconds / 5;

const unit = (id: string, side: SideId, col: number, elements: ElementState[], extra: Partial<UnitSpec> = {}) =>
  landUnit(id, at(grid, col, 2), { side, name: id, elements, ...extra });

/** Each side sees every enemy unit, so combat can be tested without the sensors. */
function seeAll(w: WorldState): void {
  for (const side of ["attacker", "defender"] as const) {
    w.contacts[side] = w.units
      .filter((u) => u.side !== side)
      .map((u) => ({ unit: u.id, position: { ...u.position }, firstSeen: 0, lastSeen: 0, inSight: true }));
  }
}

const kills = (w: WorldState, id: string) => w.events.filter((e) => e.type === "losses" && e.payload?.unit === id).reduce((n, e) => n + Object.values(e.payload!.lost as Record<string, number>).reduce((a, b) => a + b, 0), 0);

describe("strength and weapon reach", () => {
  it("counts platforms still fighting and the longest weapon that can hurt a target", () => {
    const worn = { elements: [{ ...tanks(10), count: 4 }, squads(10)] };
    expect(strength(worn)).toBeCloseTo(14 / 20, 12);
    expect(strength({ elements: [] })).toBe(1);
    expect(attackRangeM(ctx, { elements: [tanks(3)] }, { elements: [tanks(1)] })).toBe(3000);
    expect(attackRangeM(ctx, { elements: [tanks(3)] }, { elements: [squads(1)] })).toBe(0); // guns cannot hurt infantry here
    expect(attackRangeM(ctx, { elements: [tanks(3), squads(2)] }, { elements: [squads(1)] })).toBe(1500);
    expect(attackRangeM(ctx, { elements: [{ ...tanks(3), count: 0 }, squads(2)] }, { elements: [tanks(1)] })).toBe(0);
  });
});

describe("fire", () => {
  it("units in range and in sight fire at each other at the same time", () => {
    const w = createWorld({ seed: 3, units: [unit("a", "attacker", 2, [tanks(10)]), unit("d", "defender", 6, [tanks(10)])] });
    seeAll(w);
    combat(w, ctx);
    expect(w.units.map((u) => u.firing)).toEqual([[{ target: "d", indirect: false }], [{ target: "a", indirect: false }]]);
    expect(w.events.filter((e) => e.type === "fireOpened").map((e) => e.payload)).toEqual([
      { unit: "a", target: "d", indirect: false },
      { unit: "d", target: "a", indirect: false },
    ]);
    // 10 tanks × 1 shot per round × pk 0.5 × range factor 2/3: about 3.3 kills a side in the first round.
    expect(kills(w, "a") + kills(w, "d")).toBeGreaterThan(2);
    expect(w.events.find((e) => e.type === "losses")?.payload).toMatchObject({ lost: { tank: expect.any(Number) } });
    // Fire was simultaneous: both sides fired with all ten tanks even if they lost some.
    expect(w.events.filter((e) => e.type === "losses").every((e) => (e.payload!.by as string[]).length === 1)).toBe(true);
  });

  it("does not fire beyond weapon range, at unseen units, or with weapons that cannot hurt the target", () => {
    const far = createWorld({ seed: 1, units: [unit("a", "attacker", 2, [tanks(10)]), unit("d", "defender", 9, [tanks(10)])] }); // 3.5 km
    seeAll(far);
    combat(far, ctx);
    const unseen = createWorld({ seed: 1, units: [unit("a", "attacker", 2, [tanks(10)]), unit("d", "defender", 4, [tanks(10)])] });
    seeAll(unseen);
    unseen.contacts.attacker[0]!.inSight = false; // last known position only
    unseen.contacts.defender = [];
    combat(unseen, ctx);
    const wrongWeapon = createWorld({ seed: 1, units: [unit("a", "attacker", 2, [tanks(10)]), unit("d", "defender", 4, [{ ...squads(5), weapons: [] }])] });
    seeAll(wrongWeapon);
    combat(wrongWeapon, ctx);
    for (const w of [far, unseen, wrongWeapon]) expect(w.events).toEqual([]);
  });

  it("needs its own line of sight for direct fire but not for artillery", () => {
    const ridge = makeGrid(60, 5, { elevation: (c) => (c === 4 ? 80 : 0) });
    const w = createWorld({
      seed: 2,
      units: [unit("tank", "attacker", 2, [tanks(10)]), unit("battery", "attacker", 0, [guns(6)]), unit("d", "defender", 7, [{ ...tanks(10), weapons: [] }])],
    });
    seeAll(w); // as if a third unit with a clear view were spotting for them
    combat(w, ctxWith(ridge));
    expect(w.units.find((u) => u.id === "tank")!.firing).toEqual([]);
    expect(w.units.find((u) => u.id === "battery")!.firing).toEqual([{ target: "d", indirect: true }]);
  });

  it("keeps artillery from firing inside its minimum range", () => {
    const w = createWorld({ seed: 2, units: [unit("battery", "attacker", 2, [guns(6)]), unit("d", "defender", 6, [{ ...tanks(10), weapons: [] }])] }); // 2 km
    seeAll(w);
    combat(w, ctx);
    expect(w.units[0]!.firing).toEqual([]);
  });

  it("picks the platforms a weapon is best against", () => {
    const w = createWorld({ seed: 4, units: [unit("a", "attacker", 2, [tanks(20)]), unit("d", "defender", 3, [{ ...squads(30), weapons: [] }, { ...tanks(30), weapons: [] }])] });
    seeAll(w);
    for (let i = 0; i < 3; i++) combat(w, ctx);
    const lost = w.events.filter((e) => e.type === "losses").map((e) => e.payload!.lost as Record<string, number>);
    expect(lost.some((l) => (l.tank ?? 0) > 0)).toBe(true);
    expect(lost.every((l) => l.squad === undefined)).toBe(true); // tank guns are aimed at tanks, not at the infantry
  });

  it("loses fewer platforms in cover", () => {
    const losses = (terrain: TerrainClass) => {
      const g = makeGrid(60, 5, { terrain: (c) => (c === 4 ? terrain : TerrainClass.Open) });
      let total = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const w = createWorld({ seed, units: [unit("a", "attacker", 2, [tanks(10)]), unit("d", "defender", 4, [{ ...tanks(40), weapons: [] }])] });
        seeAll(w);
        combat(w, ctxWith(g));
        total += kills(w, "d");
      }
      return total;
    };
    const open = losses(TerrainClass.Open);
    const forest = losses(TerrainClass.Forest); // cover factor 0.5
    expect(open).toBeGreaterThan(100);
    expect(forest).toBeLessThan(open * 0.7);
  });
});

describe("suppression, breaking and destruction", () => {
  it("suppresses units under fire, and suppression wears off with its half-life", () => {
    const w = createWorld({ seed: 6, units: [unit("battery", "attacker", 0, [guns(6)]), unit("d", "defender", 10, [{ ...tanks(10), weapons: [] }])] });
    seeAll(w);
    combat(w, ctx);
    const target = w.units.find((u) => u.id === "d")!;
    expect(target.suppression).toBeCloseTo((6 * 0.5 * 0.2) / 10, 12); // 3 rounds at 0.2 each, shared by 10 tanks
    w.contacts.attacker = []; // the observers lose sight: the guns stop
    const before = target.suppression;
    for (let i = 0; i < 4; i++) {
      w.tick += ROUND;
      combat(w, ctx);
    }
    expect(target.suppression).toBeCloseTo(before / 2, 12); // 60 s = one half-life
  });

  it("breaks a unit below the breakpoint, which halts; a unit with nothing left is removed and forgotten", () => {
    // Slow attrition: a battery 4.5 km away wears down tanks that cannot reach it.
    const w = createWorld({ seed: 7, units: [unit("a", "attacker", 2, [tanks(10)]), unit("battery", "defender", 11, [guns(6)])] });
    seeAll(w);
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "attack", target: "battery" }] })).toBe(true);
    applyCommand(w, ctx, { kind: "addOrders", unit: "a", orders: [{ kind: "move", to: at(grid, 30, 2) }] });
    let tanksWhenBroken = -1;
    for (let i = 0; i < 2000 && w.units.some((u) => u.id === "a"); i++) {
      combat(w, ctx);
      const a = w.units.find((u) => u.id === "a");
      if (a?.broken && tanksWhenBroken < 0) {
        tanksWhenBroken = a.elements[0]!.count;
        expect(a.orders).toEqual([]); // the queued move was dropped too
        expect(w.events.at(-1)).toMatchObject({ type: "unitBroken", payload: { unit: "a" } });
      }
      w.tick += ROUND;
    }
    expect(tanksWhenBroken).toBe(4); // first below half strength
    expect(w.events.find((e) => e.type === "unitDestroyed")?.payload).toEqual({ unit: "a" });
    expect(w.units.map((u) => u.id)).toEqual(["battery"]);
    expect(w.contacts.defender).toEqual([]);
  });

  it("a broken unit does not fire", () => {
    const w = createWorld({ seed: 7, units: [unit("a", "attacker", 2, [tanks(10)]), unit("d", "defender", 4, [tanks(10)])] });
    seeAll(w);
    w.units[0]!.broken = true;
    combat(w, ctx);
    expect(w.units[0]!.firing).toEqual([]);
    expect(w.events.filter((e) => e.type === "fireOpened").map((e) => e.payload!.unit)).toEqual(["d"]);
  });
});

describe("attack orders", () => {
  /** A scout with long optics finds the target 9 km away; the tanks then attack it. */
  const setup = (seed = 1) => {
    const w = createWorld({
      seed,
      units: [
        unit("a", "attacker", 2, [tanks(10)], { sensors: [{ ...OPTICS, rangeM: 10000 }] }),
        // Unarmed, and big enough not to be destroyed by fire on the move before the attacker halts.
        unit("d", "defender", 20, [{ ...tanks(30), weapons: [] }], { sensors: [OPTICS] }),
      ],
    });
    while (w.contacts.attacker.length === 0) runTicks(w, SYSTEMS, ctx, 6);
    return w;
  };

  it("rejects attacks the unit cannot carry out", () => {
    const w = createWorld({
      seed: 1,
      units: [unit("a", "attacker", 2, [tanks(5)]), unit("a2", "attacker", 3, [tanks(5)]), unit("d", "defender", 4, [tanks(5)]), unit("inf", "defender", 5, [squads(5)])],
    });
    const reject = (target: string) => {
      const ok = applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "attack", target }] });
      return ok ? null : (w.events.at(-1)!.payload!.reason as string);
    };
    expect(reject("nobody")).toMatch(/unknown target/);
    expect(reject("a2")).toMatch(/own side/);
    expect(reject("d")).toMatch(/not spotted/);
    seeAll(w);
    expect(reject("inf")).toMatch(/no weapon/);
    expect(reject("d")).toBeNull();
    w.units[0]!.broken = true;
    expect(reject("d")).toMatch(/no longer combat effective/);
  });

  it("closes to standoff range, halts and fights, then goes on with its next order once the target is destroyed", () => {
    const w = setup();
    const next: Command = { kind: "addOrders", unit: "a", orders: [{ kind: "move", to: at(grid, 40, 2) }] };
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "attack", target: "d" }] })).toBe(true);
    applyCommand(w, ctx, next);
    const attacker = () => w.units.find((u) => u.id === "a")!;
    let engagedAt: number | null = null;
    for (let i = 0; i < 2000 && w.units.some((u) => u.id === "d"); i++) {
      runTicks(w, SYSTEMS, ctx, 1);
      const o = attacker().orders[0];
      if (engagedAt === null && o?.kind === "attack" && o.engaged) engagedAt = distanceM(attacker().position, at(grid, 20, 2));
    }
    expect(w.units.map((u) => u.id)).toEqual(["a"]);
    runTicks(w, SYSTEMS, ctx, 1); // the attack order ends at the next movement step
    // Halted at about 0.8 × 3 km (a tick of movement past it at most).
    expect(engagedAt).toBeGreaterThan(2000);
    expect(engagedAt).toBeLessThanOrEqual(2400);
    expect(w.events.find((e) => e.type === "orderCompleted" && e.payload?.outcome)?.payload).toMatchObject({ unit: "a", target: "d", outcome: "destroyed" });
    expect(attacker().orders.map((o) => o.kind)).toEqual(["move"]);
  });

  it("ends when the side loses track of the target", () => {
    const w = setup(2);
    applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "attack", target: "d" }] });
    w.contacts.attacker = [];
    runTicks(w, [movement], ctx, 1);
    expect(w.events.at(-1)).toMatchObject({ type: "orderCompleted", payload: { outcome: "lost" } });
  });
});

describe("determinism with combat", () => {
  const start = () =>
    createWorld({
      seed: 11,
      units: [
        unit("a1", "attacker", 2, [tanks(10), squads(6)], { sensors: [OPTICS] }),
        unit("a2", "attacker", 0, [guns(6)], { sensors: [OPTICS] }),
        unit("d1", "defender", 14, [tanks(6), squads(9)], { sensors: [OPTICS] }),
      ],
    });
  const commands: { tick: number; command: Command }[] = [
    { tick: 0, command: { kind: "setOrders", unit: "a1", orders: [{ kind: "move", to: at(grid, 12, 2) }] } },
  ];
  const run = (w: WorldState, until: number, cmds: typeof commands) => {
    while (w.tick < until) {
      for (const c of cmds) if (c.tick === w.tick) applyCommand(w, ctx, c.command);
      runTicks(w, SYSTEMS, ctx, 1);
    }
  };

  it("replays a battle exactly, from the start or from a snapshot", () => {
    const a = start();
    run(a, 600, commands);
    expect(a.events.some((e) => e.type === "losses")).toBe(true);
    const replay = start();
    run(replay, 600, commandsFromEvents(a.events));
    expect(hashState(replay)).toBe(hashState(a));
    const half = start();
    run(half, 250, commands);
    const resumed = cloneWorld(half);
    run(resumed, 600, commands);
    expect(hashState(resumed)).toBe(hashState(a));
  });

  it("gives a different battle with another seed", () => {
    const a = start();
    run(a, 600, commands);
    const b = start();
    b.rng = createWorld({ seed: 12 }).rng;
    run(b, 600, commands);
    expect(hashState(b)).not.toBe(hashState(a));
  });
});

describe("engagements", () => {
  it("reports a unit opening fire once for a continuous engagement, even with rounds where no shot comes off", () => {
    const sparse = { ...TEST_COMBAT, directFireShare: 0.05 };
    const w = createWorld({ seed: 9, units: [unit("a", "attacker", 2, [tanks(2)]), unit("d", "defender", 6, [{ ...tanks(40), weapons: [] }])] });
    seeAll(w);
    for (let i = 0; i < 40; i++) {
      combat(w, ctxWith(grid, undefined, sparse));
      w.tick += ROUND;
    }
    expect(w.events.filter((e) => e.type === "fireOpened")).toHaveLength(1);
    expect(w.units[0]!.firing).toEqual([{ target: "d", indirect: false }]);
  });
});

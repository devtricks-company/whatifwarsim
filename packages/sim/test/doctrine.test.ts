import { describe, expect, it } from "vitest";
import {
  applyCommand,
  commandsFromEvents,
  createWorld,
  distanceM,
  hashState,
  runTicks,
  SYSTEMS,
  type AiModel,
  type ElementState,
  type ObjectiveSpec,
  type SideId,
  type TimedCommand,
  type UnitSpec,
  type UnitState,
  type WorldState,
} from "../src";
import { ctxWith, guns, km, landUnit, OPTICS, squads, tanks, TEST_AI } from "./helpers";

const ctx = ctxWith(null);
/** Ticks between two reviews (60 s reviews, 5 s ticks). */
const REVIEW = TEST_AI.thinkSeconds / 5;

const ATTACK: AiModel = { ...TEST_AI, name: "Test attack", posture: "attack", boundM: 2000, cohesionM: 1000 };
const MOBILE: AiModel = { ...TEST_AI, name: "Test mobile defence", counterattackM: 10000 };

const unitOf = (w: WorldState, id: string): UnitState => w.units.find((u) => u.id === id)!;
/** The computer's orders, as "reason unit about". */
const aiOrders = (w: WorldState, reason?: string): string[] =>
  w.events
    .filter((e) => e.type === "command" && e.payload?.by === "ai" && (!reason || e.payload.reason === reason))
    .map((e) => [e.payload!.reason, (e.payload!.command as { unit: string }).unit, e.payload!.about].filter(Boolean).join(" "));
const handOver = (w: WorldState, side: SideId, doctrine?: AiModel) => applyCommand(w, ctx, { kind: "setAi", side, enabled: true, doctrine });
const objective = (id: string, position: ReturnType<typeof km>, extra: Partial<ObjectiveSpec> = {}): ObjectiveSpec => ({ id, name: id, position, radiusM: 1000, ...extra });

/** Tanks armed only with a machine gun (1.5 km): they must close in to hurt infantry. */
const mgTanks = (n: number): ElementState => ({ ...tanks(n), weapons: [{ weapon: "mg", count: 1 }] });
/** Infantry that cannot fire back, so tests are not decided by who wins. */
const targets = (n: number): ElementState => ({ ...squads(n), weapons: [] });
const tank = (id: string, position: ReturnType<typeof km>, extra: Partial<UnitSpec> = {}): UnitSpec =>
  landUnit(id, position, { elements: [mgTanks(4)], sensors: [OPTICS], ...extra });
const infantry = (id: string, position: ReturnType<typeof km>, extra: Partial<UnitSpec> = {}): UnitSpec =>
  landUnit(id, position, { side: "defender", elements: [targets(4)], targetClass: "infantry", mobility: "foot", ...extra });

function runUntil(w: WorldState, done: () => boolean, limit = 5000): void {
  for (let i = 0; i < limit && !done(); i++) runTicks(w, SYSTEMS, ctx, 1);
  expect(done()).toBe(true);
}

describe("doctrines", () => {
  it("come with the hand-over; one can be changed while the computer plays the side; a bad one is refused", () => {
    const w = createWorld({ seed: 1, units: [tank("a", km(0)), tank("d", km(20), { side: "defender" })] });
    expect(handOver(w, "attacker", ATTACK)).toBe(true);
    expect(w.ai.attacker).toEqual({ doctrine: ATTACK, posts: {}, nextThink: 0 });
    runTicks(w, SYSTEMS, ctx, 1);
    const posts = JSON.parse(JSON.stringify(w.ai.attacker!.posts)) as Record<string, unknown>;

    const slower = { ...ATTACK, thinkSeconds: 120 };
    expect(handOver(w, "attacker", slower)).toBe(true);
    expect(w.ai.attacker).toEqual({ doctrine: slower, posts, nextThink: REVIEW });
    runTicks(w, SYSTEMS, ctx, REVIEW);
    expect(w.ai.attacker!.nextThink).toBe(REVIEW + 2 * REVIEW);

    // Without a doctrine: the context's.
    expect(handOver(w, "defender")).toBe(true);
    expect(w.ai.defender!.doctrine).toEqual(TEST_AI);

    expect(handOver(w, "attacker", { ...ATTACK, thinkSeconds: 0 })).toBe(false);
    expect(w.events.at(-1)).toMatchObject({ type: "commandRejected", payload: { reason: "the doctrine's thinkSeconds must be a positive number" } });
    expect(handOver(w, "attacker", { ...ATTACK, posture: "raid" as "attack" })).toBe(false);
    expect(w.events.at(-1)).toMatchObject({ type: "commandRejected", payload: { reason: 'unknown posture "raid"' } });
    expect(handOver(w, "attacker", { ...ATTACK, resupplyLevel: 2 })).toBe(false);
    expect(handOver(w, "attacker", { ...ATTACK, boundM: 0 })).toBe(false);
    expect(w.events.at(-1)).toMatchObject({ type: "commandRejected", payload: { reason: "the doctrine's boundM must be a positive number" } });
    // In defence, bounds are not used.
    expect(handOver(w, "defender", { ...TEST_AI, boundM: 0, cohesionM: 0 })).toBe(true);
    expect(w.ai.attacker!.doctrine).toEqual(slower);
  });
});

describe("attack", () => {
  it("advances a bound at a time on the nearest objective it does not hold, leaves a garrison there and goes on; once it holds enough, it holds", () => {
    const w = createWorld({
      seed: 2,
      units: [tank("t1", km(0)), tank("t2", km(0, 0.5))],
      objectives: [objective("far", km(8, 8)), objective("near", km(8))],
      victory: { needed: 2, holdFor: 1800, timeLimit: 10 * 3600 },
    });
    handOver(w, "attacker", ATTACK);
    runTicks(w, SYSTEMS, ctx, 1);
    expect(aiOrders(w)).toEqual(["advance t1 near", "advance t2 near"]);
    expect(distanceM(km(0), unitOf(w, "t1").orders[0]!.to)).toBeCloseTo(2000, -1);

    runUntil(w, () => w.objectives[1]!.holder === "attacker");
    const took = w.time;
    runUntil(w, () => w.objectives[0]!.holder === "attacker");
    const both = w.time;
    // One of the two stayed on the first objective; the other went on to the second.
    const onNear = ["t1", "t2"].filter((id) => distanceM(unitOf(w, id).position, km(8)) <= 1000);
    expect(onNear).toHaveLength(1);
    const later = w.events.filter((e) => e.type === "command" && e.payload?.by === "ai" && e.payload.reason === "advance" && e.time > took);
    expect(later.length).toBeGreaterThan(0);
    expect(later.every((e) => e.payload!.about === "far" && (e.payload!.command as { unit: string }).unit !== onNear[0])).toBe(true);

    runUntil(w, () => w.victory!.outcome !== null);
    expect(w.victory!.outcome).toMatchObject({ winner: "attacker", reason: "held" });
    expect(w.events.some((e) => e.type === "command" && e.payload?.reason === "advance" && e.time > both)).toBe(false);
  });

  it("holds once the attacker holds as many objectives as it needs", () => {
    const run = (needed: number) => {
      const w = createWorld({
        seed: 2,
        units: [tank("t1", km(0)), tank("t2", km(-3))],
        objectives: [objective("a", km(0), { holder: "attacker" }), objective("b", km(8))],
        victory: { needed, holdFor: 3600, timeLimit: 10 * 3600 },
      });
      handOver(w, "attacker", ATTACK);
      runTicks(w, SYSTEMS, ctx, 5 * REVIEW);
      return aiOrders(w);
    };
    expect(run(1)).toEqual([]);
    // t1 stays on "a" as its garrison; t2 sets off for "b".
    expect(run(2)[0]).toBe("advance t2 b");
  });

  it("keeps the force together: a unit well ahead of the others waits for them", () => {
    const run = (cohesionM: number) => {
      const w = createWorld({
        seed: 3,
        units: [tank("fast", km(0)), tank("slow", km(0, 0.5), { mobility: "foot", elements: [squads(4)], targetClass: "infantry" })],
        objectives: [objective("far", km(20))],
      });
      handOver(w, "attacker", { ...ATTACK, cohesionM });
      let gap = 0;
      for (let i = 0; i < 360; i++) {
        runTicks(w, SYSTEMS, ctx, 1);
        gap = Math.max(gap, distanceM(unitOf(w, "slow").position, km(20)) - distanceM(unitOf(w, "fast").position, km(20)));
      }
      return gap;
    };
    // It moves on only while it is at most 1 km ahead, a 2 km bound at a time.
    expect(run(1000)).toBeLessThanOrEqual(3000);
    expect(run(50000)).toBeGreaterThan(6000);
  });

  it("goes after an enemy it sees near it on the way, then moves on", () => {
    // 2.5 km off its way: beyond its machine guns as it drives past, so it has to go after it.
    const w = createWorld({ seed: 4, units: [tank("t", km(0)), infantry("d", km(5, 2.5))], objectives: [objective("obj", km(10))] });
    handOver(w, "attacker", ATTACK);
    runUntil(w, () => aiOrders(w, "engage").length > 0);
    expect(aiOrders(w, "engage")).toEqual(["engage t d"]);
    expect(distanceM(unitOf(w, "t").position, km(5, 2.5))).toBeLessThanOrEqual(ATTACK.engageRadiusM);
    runUntil(w, () => !w.units.some((u) => u.id === "d") || unitOf(w, "d").broken);
    runUntil(w, () => w.objectives[0]!.holder === "attacker");
  });

  it("with no objectives, heads for where it last saw the enemy; with none seen, it holds", () => {
    const seen = createWorld({ seed: 5, units: [tank("t", km(0)), infantry("d", km(3.5))] });
    handOver(seen, "attacker", ATTACK);
    // Once it has seen the infantry 3.5 km away (its optics reach 4 km), beyond the 3 km it engages at.
    runUntil(seen, () => aiOrders(seen).length > 0);
    expect(aiOrders(seen)).toEqual(["advance t d"]);

    const unseen = createWorld({ seed: 5, units: [tank("t", km(0)), infantry("d", km(30))] });
    handOver(unseen, "attacker", ATTACK);
    runTicks(unseen, SYSTEMS, ctx, 5 * REVIEW);
    expect(aiOrders(unseen)).toEqual([]);
  });

  it("moves artillery up behind the force to keep the target in reach, never ahead of it", () => {
    const run = (target: number) => {
      const w = createWorld({
        seed: 6,
        units: [tank("t", km(10)), landUnit("g", km(0), { elements: [guns(2)], targetClass: "light-armor" })],
        objectives: [objective("obj", km(target))],
      });
      handOver(w, "attacker", ATTACK);
      runTicks(w, SYSTEMS, ctx, 1);
      return { orders: aiOrders(w, "moveUp"), to: unitOf(w, "g").orders[0]?.to };
    };
    // 30 km away: beyond 80% of its 20 km reach; one 2 km bound toward it.
    const far = run(30);
    expect(far.orders).toEqual(["moveUp g obj"]);
    expect(distanceM(km(0), far.to!)).toBeCloseTo(2000, -1);
    // 14 km away: in reach.
    expect(run(14).orders).toEqual([]);
  });
});

describe("defence", () => {
  it("with counterattacks, posts units near an objective the enemy has taken to it, and takes it back", () => {
    const run = (doctrine: AiModel) => {
      const w = createWorld({
        seed: 7,
        units: [
          infantry("a", km(0), { side: "attacker" }),
          tank("d1", km(5), { side: "defender" }),
          tank("d2", km(0, 6), { side: "defender" }),
        ],
        objectives: [objective("lost", km(0), { holder: "attacker" }), objective("held", km(0, 6))],
      });
      handOver(w, "defender", doctrine);
      return w;
    };
    const mobile = run(MOBILE);
    runTicks(mobile, SYSTEMS, ctx, 1);
    // d2 holds its own objective, though it is near enough.
    expect(aiOrders(mobile)).toEqual(["counterattack d1 lost"]);
    expect(mobile.ai.defender!.posts.d1).toEqual(km(0));
    runUntil(mobile, () => mobile.objectives[0]!.holder === "defender");
    expect(mobile.units.some((u) => u.id === "a" && !u.broken)).toBe(false);

    const positional = run(TEST_AI);
    runTicks(positional, SYSTEMS, ctx, 10 * REVIEW);
    expect(aiOrders(positional)).toEqual([]);
  });
});

it("replays exactly from the player's commands alone when the computer plays both sides", () => {
  const start = () =>
    createWorld({
      seed: 8,
      units: [
        tank("t1", km(0)),
        tank("t2", km(0, 1)),
        landUnit("g", km(-2), { elements: [guns(2)], targetClass: "light-armor" }),
        tank("d1", km(9), { side: "defender", elements: [tanks(3)] }),
        infantry("d2", km(14, 1), { sensors: [OPTICS], elements: [squads(6)] }),
      ],
      objectives: [objective("o1", km(9)), objective("o2", km(14, 1))],
      victory: { needed: 2, holdFor: 1800, timeLimit: 4 * 3600 },
    });
  const commands: TimedCommand[] = [
    { tick: 0, command: { kind: "setAi", side: "attacker", enabled: true, doctrine: ATTACK } },
    { tick: 0, command: { kind: "setAi", side: "defender", enabled: true, doctrine: MOBILE } },
  ];
  const run = (w: WorldState, cmds: readonly TimedCommand[]) => {
    while (w.tick < 2000) {
      for (const c of cmds) if (c.tick === w.tick) applyCommand(w, ctx, c.command);
      runTicks(w, SYSTEMS, ctx, 1);
    }
  };
  const a = start();
  run(a, commands);
  expect(aiOrders(a, "advance").length).toBeGreaterThan(0);
  expect(a.events.some((e) => e.type === "losses")).toBe(true);
  expect(commandsFromEvents(a.events)).toEqual(commands);
  const replay = start();
  run(replay, commandsFromEvents(a.events));
  expect(hashState(replay)).toBe(hashState(a));
});

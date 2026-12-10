import { describe, expect, it } from "vitest";
import {
  applyCommand,
  cloneWorld,
  commandsFromEvents,
  createWorld,
  distanceM,
  hashState,
  inPlay,
  outOfWeapons,
  runTicks,
  SYSTEMS,
  type Command,
  type UnitCommand,
  type SimEvent,
  type UnitState,
  type WorldState,
} from "../src";
import { airUnit, ctxWith, fighters, km, landUnit, POD, RADAR, sams, strikers, tanks, TEST_AIR } from "./helpers";

/** No grid: flights do not need one, and sight lines are clear. */
const ctx = ctxWith(null);

const unitOf = (w: WorldState, id: string): UnitState => w.units.find((u) => u.id === id)!;
const eventsOf = (w: WorldState, type: string, unit?: string): SimEvent[] =>
  w.events.filter((e) => e.type === type && (unit === undefined || e.payload?.unit === unit));
const order = (w: WorldState, unit: string, orders: UnitCommand["orders"], kind: UnitCommand["kind"] = "setOrders") =>
  applyCommand(w, ctx, { kind, unit, orders } as Command);

/** Run until `done` holds (checked after every tick), at most `limit` ticks; returns the ticks run. */
function runUntil(w: WorldState, done: () => boolean, limit = 2000): number {
  for (let t = 1; t <= limit; t++) {
    runTicks(w, SYSTEMS, ctx, 1);
    if (done()) return t;
  }
  throw new Error(`not done after ${limit} ticks`);
}

describe("flights", () => {
  it("wait at their base out of play, take off for a patrol, fly at cruise speed and hold on station", () => {
    const w = createWorld({
      seed: 1,
      units: [
        airUnit("f", km(0), { elements: [fighters(4)] }),
        // An enemy radar right next to the base sees nothing while the flight is on the ground.
        landUnit("radar", km(2), { side: "defender", elements: [sams(1)], sensors: [RADAR] }),
      ],
    });
    runTicks(w, SYSTEMS, ctx, 20);
    const f = unitOf(w, "f");
    expect(f.flight!.status).toBe("ready");
    expect(inPlay(f)).toBe(false);
    expect(w.contacts.defender).toEqual([]);
    expect(eventsOf(w, "tookOff")).toEqual([]);

    expect(order(w, "f", [{ kind: "patrol", to: km(60) }])).toBe(true);
    runTicks(w, SYSTEMS, ctx, 1);
    expect(f.flight!.status).toBe("airborne");
    expect(eventsOf(w, "tookOff", "f")).toHaveLength(1);
    // 200 m/s for one 5 s tick.
    expect(distanceM(km(0), f.position)).toBeCloseTo(1000, 0);

    // About 60 km at 1 km per tick: on station on the tick that covers the last metre.
    const ticks = runUntil(w, () => eventsOf(w, "onStation", "f").length > 0);
    expect(ticks + 1).toBe(Math.ceil(distanceM(km(0), km(60)) / 1000));
    expect(distanceM(f.position, km(60))).toBeLessThan(1);
    runTicks(w, SYSTEMS, ctx, 10);
    expect(distanceM(f.position, km(60))).toBeLessThan(1);
    expect(f.flight!.fuelSeconds).toBe(3600 - (ticks + 1 + 10) * 5);
    expect(f.orders[0]).toMatchObject({ kind: "patrol", onStation: true });
  });

  it("turn for home on low fuel, land, refuel and rearm, then fly the patrol again", () => {
    const w = createWorld({ seed: 1, units: [airUnit("f", km(0), { elements: [fighters(2)], flight: { base: km(0), cruiseKph: 720, enduranceSeconds: 1200 } })] });
    const f = unitOf(w, "f");
    f.elements[0]!.weapons[0]!.rounds = 1; // spent some missiles earlier
    order(w, "f", [{ kind: "patrol", to: km(60) }]);
    runUntil(w, () => eventsOf(w, "tookOff", "f").length === 2, 400);

    const types = w.events.filter((e) => e.payload?.unit === "f" && e.type !== "command").map((e) => e.type);
    expect(types).toEqual(["tookOff", "onStation", "returning", "landed", "flightReady", "tookOff"]);
    expect(eventsOf(w, "returning", "f")[0]!.payload!.reason).toBe("fuel");
    // It turned with fuel for the 300 s flight home plus the 20 % reserve.
    const turned = eventsOf(w, "returning", "f")[0]!.time;
    expect(1200 - turned).toBeGreaterThanOrEqual(1.2 * 300);
    const landed = eventsOf(w, "landed", "f")[0]!;
    expect(landed.payload!.readyAt).toBe(landed.time + TEST_AIR.turnaroundSeconds);
    expect(eventsOf(w, "flightReady", "f")[0]!.time).toBeGreaterThanOrEqual(landed.payload!.readyAt as number);
    // Refuelled and rearmed, and back on the same patrol.
    expect(f.flight!.fuelSeconds).toBeGreaterThan(1150);
    expect(f.elements[0]!.weapons[0]!.rounds).toBe(4);
    expect(f.orders).toMatchObject([{ kind: "patrol" }]);
    expect(f.flight!.status).toBe("airborne");
  });

  it("strike a spotted ground target from standoff range and go home to rearm when out of bombs", () => {
    const w = createWorld({
      seed: 3,
      units: [
        airUnit("s", km(0), { elements: [strikers(4)], sensors: [POD] }),
        landUnit("d", km(80), { side: "defender", elements: [{ ...tanks(20), weapons: [] }] }),
      ],
    });
    // Reported by someone else earlier: the side knows where the tanks are.
    w.contacts.attacker = [{ unit: "d", position: km(80), firstSeen: 0, lastSeen: 0, inSight: false }];
    expect(order(w, "s", [{ kind: "attack", target: "d" }])).toBe(true);
    const s = unitOf(w, "s");
    expect(s.orders[0]!.path).toEqual([km(0), km(80)]);

    // Fly it home, noting how close it came while bombing.
    let closest = Infinity;
    runUntil(w, () => {
      if (s.firing.length > 0) closest = Math.min(closest, distanceM(s.position, km(80)));
      return eventsOf(w, "landed", "s").length > 0;
    });
    const losses = eventsOf(w, "losses", "d");
    expect(losses.length).toBeGreaterThan(0);
    expect(losses[0]!.payload!.by).toEqual(["s"]);
    expect(unitOf(w, "d").elements[0]!.count).toBeLessThan(20);
    // All 8 bombs dropped, from no closer than the standoff distance: 8 km slant from 5 km up is 6.2 km
    // away, reached in 1 km steps (it starts bombing on the way in, once within the bombs' 10 km reach).
    expect(s.elements[0]!.weapons[0]!.rounds).toBe(0);
    expect(closest).toBeGreaterThan(5900);
    expect(closest).toBeLessThan(6300);
    expect(eventsOf(w, "orderCompleted", "s").map((e) => e.payload!.outcome)).toEqual(["noWeapons"]);
    expect(eventsOf(w, "returning", "s").map((e) => e.payload!.reason)).toEqual(["weapons"]);
    expect(s.flight!.status).toBe("turnaround");
    expect(s.position).toEqual(km(0));
  });

  it("are shot at by air defence that sees them in range, and break and go home after heavy losses", () => {
    const w = createWorld({
      seed: 6,
      units: [
        airUnit("f", km(0), { elements: [{ ...fighters(4), weapons: [] }] }),
        landUnit("sam", km(70), { side: "defender", elements: [sams(4)], sensors: [RADAR] }),
      ],
    });
    order(w, "f", [{ kind: "patrol", to: km(60) }]);
    runUntil(w, () => unitOf(w, "f")?.broken === true || !w.units.some((u) => u.id === "f"));
    expect(eventsOf(w, "fireOpened", "sam").map((e) => e.payload!.target)).toEqual(["f"]);
    expect(eventsOf(w, "losses", "f").length).toBeGreaterThan(0);
    // With this seed one aircraft is left: the flight is broken, its orders dropped, so it heads home.
    const f = unitOf(w, "f");
    expect(f.broken).toBe(true);
    expect(f.elements[0]!.count).toBe(1);
    runTicks(w, SYSTEMS, ctx, 1);
    expect(f.orders).toEqual([]);
    expect(f.flight!.status).toBe("returning");
    expect(f.suppression).toBe(0);
    // It is not sent back in.
    expect(order(w, "f", [{ kind: "patrol", to: km(60) }])).toBe(false);
    expect(w.events.at(-1)!.payload!.reason).toBe("f is no longer combat effective");
  });

  it("on patrol engage enemy aircraft within missile range, and go home when their missiles are spent", () => {
    const w = createWorld({
      seed: 8,
      units: [
        airUnit("a", km(0), { elements: [fighters(8)], sensors: [RADAR] }),
        airUnit("d", km(100), { side: "defender", elements: [fighters(8)], sensors: [RADAR] }),
      ],
    });
    order(w, "a", [{ kind: "patrol", to: km(35) }]);
    order(w, "d", [{ kind: "patrol", to: km(65) }]);
    runUntil(w, () => eventsOf(w, "returning").length > 0);
    expect(eventsOf(w, "fireOpened", "a").map((e) => e.payload!.target)).toEqual(["d"]);
    expect(eventsOf(w, "fireOpened", "d").map((e) => e.payload!.target)).toEqual(["a"]);
    expect(eventsOf(w, "losses").length).toBeGreaterThan(0);
    for (const u of w.units) expect(u.suppression).toBe(0);
    runUntil(w, () => w.units.every((u) => u.flight!.status !== "airborne"));
    for (const u of w.units) {
      // Each went home because it broke (no orders left) or ran out of missiles.
      expect(u.broken || outOfWeapons(u)).toBe(true);
    }
  });

  it("sent home for want of orders turn back when given new ones", () => {
    const w = createWorld({ seed: 1, units: [airUnit("f", km(0), { elements: [fighters(2)] })] });
    order(w, "f", [{ kind: "patrol", to: km(60) }]);
    runTicks(w, SYSTEMS, ctx, 30);
    order(w, "f", []);
    runTicks(w, SYSTEMS, ctx, 1);
    const f = unitOf(w, "f");
    expect(f.flight).toMatchObject({ status: "returning", returnReason: "orders" });
    const there = distanceM(km(0), f.position);
    order(w, "f", [{ kind: "patrol", to: km(60) }]);
    runTicks(w, SYSTEMS, ctx, 1);
    expect(f.flight!.status).toBe("airborne");
    expect(distanceM(km(0), f.position)).toBeGreaterThan(there);
    expect(f.orders[0]!.path[0]).not.toEqual(km(0));
  });

  it("are only given orders that suit them", () => {
    const w = createWorld({
      seed: 1,
      units: [
        airUnit("s", km(0), { elements: [strikers(2)] }),
        landUnit("tank", km(10), { elements: [tanks(4)] }),
        airUnit("e", km(100), { side: "defender", elements: [fighters(2)] }),
        landUnit("t2", km(50), { side: "defender", elements: [tanks(4)] }),
      ],
    });
    w.contacts.attacker = ["e", "t2"].map((id) => ({ unit: id, position: km(50), firstSeen: 0, lastSeen: 0, inSight: true }));
    const reason = (unit: string, orders: UnitCommand["orders"]) => {
      expect(order(w, unit, orders)).toBe(false);
      return w.events.at(-1)!.payload!.reason;
    };
    expect(reason("s", [{ kind: "move", to: km(5) }])).toBe("s is a flight: send it on patrol or to attack instead");
    expect(reason("tank", [{ kind: "patrol", to: km(5) }])).toBe("only aircraft patrol: send tank with a move order instead");
    expect(reason("tank", [{ kind: "attack", target: "e" }])).toBe("tank cannot chase aircraft: it fires at them by itself when they come in range");
    expect(reason("s", [{ kind: "attack", target: "e" }])).toBe("s has no weapon that can hurt that unit");
    expect(order(w, "s", [{ kind: "attack", target: "t2" }])).toBe(true);
    unitOf(w, "s").elements[0]!.weapons[0]!.rounds = 0;
    expect(reason("s", [{ kind: "attack", target: "t2" }])).toBe("s has no weapon that can hurt that unit");
  });
});

describe("determinism with flights", () => {
  const start = () =>
    createWorld({
      seed: 21,
      units: [
        airUnit("a", km(0), { elements: [fighters(4)], sensors: [RADAR] }),
        airUnit("s", km(0), { elements: [strikers(4)], sensors: [POD] }),
        landUnit("sam", km(90), { side: "defender", elements: [sams(2)], sensors: [RADAR] }),
        airUnit("d", km(150), { side: "defender", elements: [fighters(4)], sensors: [RADAR] }),
      ],
    });
  const commands: { tick: number; command: Command }[] = [
    { tick: 0, command: { kind: "setOrders", unit: "a", orders: [{ kind: "patrol", to: km(50) }] } },
    { tick: 0, command: { kind: "setOrders", unit: "d", orders: [{ kind: "patrol", to: km(100) }] } },
    { tick: 40, command: { kind: "setOrders", unit: "s", orders: [{ kind: "patrol", to: km(70) }] } },
  ];
  const run = (w: WorldState, until: number, cmds: typeof commands) => {
    while (w.tick < until) {
      for (const c of cmds) if (c.tick === w.tick) applyCommand(w, ctx, c.command);
      runTicks(w, SYSTEMS, ctx, 1);
    }
  };

  it("replays an air battle exactly, from the start or from a snapshot", () => {
    const a = start();
    run(a, 900, commands);
    expect(a.events.some((e) => e.type === "losses")).toBe(true);
    expect(a.events.some((e) => e.type === "landed")).toBe(true);
    const replay = start();
    run(replay, 900, commandsFromEvents(a.events));
    expect(hashState(replay)).toBe(hashState(a));
    const half = start();
    run(half, 350, commands);
    const resumed = cloneWorld(half);
    run(resumed, 900, commands);
    expect(hashState(resumed)).toBe(hashState(a));
  });
});

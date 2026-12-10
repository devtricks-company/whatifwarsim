import { TerrainClass } from "@whatifsim/geo/grid";
import { describe, expect, it } from "vitest";
import {
  applyCommand,
  createWorld,
  distanceM,
  hashState,
  lineOfSight,
  movement,
  runTicks,
  sensors,
  sightChance,
  type UnitSpec,
  type WorldState,
} from "../src";
import { at, ctxWith, landUnit, makeGrid, OPTICS, TEST_DETECTION } from "./helpers";

const clutter = TEST_DETECTION.clutterHeightM;

describe("line of sight", () => {
  it("is clear over flat open ground and blocked by a ridge", () => {
    const flat = makeGrid(30, 3);
    expect(lineOfSight(flat, clutter, at(flat, 2, 1), 3, at(flat, 27, 1), 2.5)).toBe(true);
    const ridge = makeGrid(30, 3, { elevation: (c) => (c === 15 ? 50 : 0) });
    expect(lineOfSight(ridge, clutter, at(ridge, 2, 1), 3, at(ridge, 27, 1), 2.5)).toBe(false);
  });

  it("lets an observer on high ground see over a lower ridge", () => {
    const grid = makeGrid(30, 3, { elevation: (c) => (c === 2 ? 300 : c === 15 ? 50 : 0) });
    expect(lineOfSight(grid, clutter, at(grid, 2, 1), 3, at(grid, 27, 1), 2.5)).toBe(true);
  });

  it("is blocked by forest in between but not by forest around the target", () => {
    const between = makeGrid(30, 3, { terrain: (c) => (c === 15 ? TerrainClass.Forest : TerrainClass.Open) });
    expect(lineOfSight(between, clutter, at(between, 2, 1), 3, at(between, 27, 1), 2.5)).toBe(false);
    const around = makeGrid(30, 3, { terrain: (c) => (c === 27 ? TerrainClass.Forest : TerrainClass.Open) });
    expect(lineOfSight(around, clutter, at(around, 2, 1), 3, at(around, 27, 1), 2.5)).toBe(true);
  });

  it("ends at the horizon over long flat distances", () => {
    // With refraction, 3 m and 2.5 m eyes see each other to about 13.7 km over flat ground.
    const grid = makeGrid(50, 3);
    expect(lineOfSight(grid, clutter, at(grid, 2, 1), 3, at(grid, 22, 1), 2.5)).toBe(true); // 10 km
    expect(lineOfSight(grid, clutter, at(grid, 2, 1), 3, at(grid, 42, 1), 2.5)).toBe(false); // 20 km
  });

  it("treats the sea as flat at sea level", () => {
    const grid = makeGrid(30, 3, { terrain: (c) => (c > 5 && c < 25 ? TerrainClass.Water : TerrainClass.Open), elevation: (c) => (c > 5 && c < 25 ? -800 : 0) });
    expect(lineOfSight(grid, clutter, at(grid, 2, 1), 3, at(grid, 27, 1), 2.5)).toBe(true);
  });
});

describe("chance of spotting", () => {
  const grid = makeGrid(20, 5);
  const ctx = ctxWith(grid);
  const observer = landUnit("o", at(grid, 2, 2), { sensors: [OPTICS] });
  const targetAt = (col: number, extra: Partial<UnitSpec> = {}) => ({ ...landUnit("t", at(grid, col, 2), { side: "defender", ...extra }), orders: [] });
  const watcher = { ...observer, orders: [] };

  it("is high close in and falls to zero at the edge of the range", () => {
    const near = targetAt(6); // 2 km of 4 km
    expect(sightChance(ctx, watcher, near)).toBeCloseTo(1 - (distanceM(watcher.position, near.position) / 4000) ** 2, 12);
    expect(sightChance(ctx, watcher, near)).toBeCloseTo(0.75, 2);
    expect(sightChance(ctx, watcher, targetAt(11))).toBe(0); // 4.5 km
  });

  it("shrinks the range for low-signature targets and targets in cover", () => {
    expect(sightChance(ctx, watcher, targetAt(8, { signature: "low" }))).toBe(0); // 3 km > 0.6 × 4 km
    const wooded = makeGrid(20, 5, { terrain: (c) => (c === 8 ? TerrainClass.Forest : TerrainClass.Open) });
    expect(sightChance(ctxWith(wooded), watcher, targetAt(8))).toBe(0); // 3 km > 0.5 × 4 km
    expect(sightChance(ctxWith(wooded), watcher, targetAt(5))).toBeGreaterThan(0);
  });

  it("only sees target classes the sensor can detect", () => {
    expect(sightChance(ctx, watcher, targetAt(5, { targetClass: "rotary-wing" }))).toBe(0);
  });

  it("needs a clear line of sight for optics but not for other sensors", () => {
    const ridge = makeGrid(20, 5, { elevation: (c) => (c === 4 ? 60 : 0) });
    expect(sightChance(ctxWith(ridge), watcher, targetAt(6))).toBe(0);
    const listener = { ...watcher, sensors: [{ ...OPTICS, lineOfSight: false }] };
    expect(sightChance(ctxWith(ridge), listener, targetAt(6))).toBeGreaterThan(0);
  });
});

describe("fog of war", () => {
  const grid = makeGrid(40, 5);
  const ctx = ctxWith(grid);
  const scanTicks = TEST_DETECTION.scanSeconds / 5;

  /** An attacker with optics at column 2 and a defender (no sensors) at `col`. */
  const setup = (col: number, seed = 1): WorldState =>
    createWorld({
      seed,
      units: [landUnit("a", at(grid, 2, 2), { sensors: [OPTICS] }), landUnit("d", at(grid, col, 2), { side: "defender", name: "Defender" })],
    });
  const contactEvents = (w: WorldState) => w.events.filter((e) => e.type.startsWith("contact"));

  it("spots a nearby enemy, only at scan times, and only for the side that can see", () => {
    const w = setup(6);
    runTicks(w, [movement, sensors], ctx, 20 * scanTicks);
    expect(w.contacts.attacker).toEqual([expect.objectContaining({ unit: "d", inSight: true, position: at(grid, 6, 2) })]);
    expect(w.contacts.defender).toEqual([]);
    expect(contactEvents(w).every((e) => e.tick % scanTicks === 0)).toBe(true);
    expect(contactEvents(w)[0]).toMatchObject({ type: "contactGained", payload: { side: "attacker", unit: "d" } });
  });

  it("keeps tracking a spotted enemy near the edge of the range without flickering", () => {
    const w = setup(9); // 3.5 km: about a 23 % chance per look
    runTicks(w, [movement, sensors], ctx, 200 * scanTicks);
    const events = contactEvents(w);
    expect(events.map((e) => e.type)).toEqual(["contactGained"]);
  });

  it("keeps the last known position after losing sight, then forgets it", () => {
    const w = setup(5);
    runTicks(w, [movement, sensors], ctx, 10 * scanTicks);
    expect(w.contacts.attacker[0]?.inSight).toBe(true);
    // The defender drives away east, out of range.
    applyCommand(w, ctx, { kind: "setOrders", unit: "d", orders: [{ kind: "move", to: at(grid, 38, 2) }] });
    // Out of range after about 500 s; still remembered 400 s later (memory: 600 s).
    runTicks(w, [movement, sensors], ctx, 30 * scanTicks);
    const lost = w.events.find((e) => e.type === "contactLost")!;
    expect(lost.payload).toEqual({ side: "attacker", unit: "d" });
    const contact = w.contacts.attacker[0]!;
    expect(contact.inSight).toBe(false);
    expect(distanceM(contact.position, at(grid, 2, 2))).toBeLessThan(4000);
    expect(distanceM(w.units[1]!.position, at(grid, 2, 2))).toBeGreaterThan(4000);
    // Forgotten once the memory runs out.
    runTicks(w, [movement, sensors], ctx, (TEST_DETECTION.memorySeconds / 5) + scanTicks);
    expect(w.contacts.attacker).toEqual([]);
  });

  it("never spots an enemy behind a ridge", () => {
    const ridge = makeGrid(40, 5, { elevation: (c) => (c === 4 ? 60 : 0) });
    const w = setup(6);
    runTicks(w, [movement, sensors], ctxWith(ridge), 100 * scanTicks);
    expect(w.contacts.attacker).toEqual([]);
  });

  it("uses the seed for when a far enemy is first spotted, and repeats it exactly", () => {
    const firstSighting = (seed: number) => {
      const w = setup(9, seed);
      runTicks(w, [movement, sensors], ctx, 100 * scanTicks);
      return w.events.find((e) => e.type === "contactGained")?.tick;
    };
    const ticks = [1, 2, 3, 4, 5, 6].map(firstSighting);
    expect(new Set(ticks).size).toBeGreaterThan(1);
    expect([1, 2, 3, 4, 5, 6].map(firstSighting)).toEqual(ticks);
    const a = setup(9, 7);
    const b = setup(9, 7);
    runTicks(a, [movement, sensors], ctx, 100 * scanTicks);
    runTicks(b, [movement, sensors], ctx, 100 * scanTicks);
    expect(hashState(a)).toBe(hashState(b));
  });
});

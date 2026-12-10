import { TerrainClass } from "@whatifsim/geo/grid";
import { describe, expect, it } from "vitest";
import { applyCommand, createWorld, distanceM, interpolateGreatCircle, movement, runTicks, type GeoPoint, type SimContext, type UnitSpec, type WorldState } from "../src";
import { at, ctxWith, landUnit, makeGrid } from "./helpers";

describe("geo helpers", () => {
  it("measures one degree of latitude as about 111 km", () => {
    expect(distanceM({ lon: 0, lat: 0 }, { lon: 0, lat: 1 })).toBeCloseTo(111_195, -1);
  });

  it("interpolates along the great circle", () => {
    const a = { lon: 10, lat: 40 };
    const b = { lon: 12, lat: 41 };
    expect(interpolateGreatCircle(a, b, 0)).toEqual(expect.objectContaining({ lon: expect.closeTo(10, 9), lat: expect.closeTo(40, 9) }));
    expect(interpolateGreatCircle(a, b, 1)).toEqual(expect.objectContaining({ lon: expect.closeTo(12, 9), lat: expect.closeTo(41, 9) }));
    const mid = interpolateGreatCircle(a, b, 0.5);
    expect(distanceM(a, mid)).toBeCloseTo(distanceM(mid, b), 3);
  });
});

/** A world with one unit that has been sent to `to`. */
function sent(ctx: SimContext, unit: UnitSpec, ...stops: GeoPoint[]): WorldState {
  const w = createWorld({ seed: 1, units: [unit] });
  expect(applyCommand(w, ctx, { kind: "setOrders", unit: unit.id, orders: stops.map((to) => ({ kind: "move", to })) })).toBe(true);
  return w;
}

const types = (w: WorldState) => w.events.map((e) => e.type);

describe("movement speed", () => {
  const start = { lon: 25, lat: 35 };
  const far = { lon: 25.5, lat: 35 };

  it("moves at the open-ground rate without a grid, capped by the unit's top speed", () => {
    const ctx = ctxWith(null);
    const fast = sent(ctx, landUnit("a", start), far);
    runTicks(fast, [movement], ctx, 10); // 5 m/s for 50 s
    expect(distanceM(start, fast.units[0]!.position)).toBeCloseTo(250, 6);

    const slow = sent(ctx, landUnit("a", start, { maxSpeedKph: 9 }), far);
    runTicks(slow, [movement], ctx, 10); // capped at 2.5 m/s
    expect(distanceM(start, slow.units[0]!.position)).toBeCloseTo(125, 6);
  });

  it("uses the rate of the ground it is on", () => {
    for (const [grid, mps] of [
      [makeGrid(20, 20, { terrain: () => TerrainClass.Forest }), 2],
      [makeGrid(20, 20, { road: () => true }), 10],
      [makeGrid(20, 20, { elevation: (c) => 150 * c }), 2.5], // 30 % slope halves the open rate for tracked units
    ] as const) {
      const ctx = ctxWith(grid);
      const from = at(grid, 3, 10);
      const w = sent(ctx, landUnit("a", from), at(grid, 16, 10));
      runTicks(w, [movement], ctx, 4);
      expect(distanceM(from, w.units[0]!.position)).toBeCloseTo(mps * 20, 6);
    }
  });
});

describe("orders", () => {
  const ctx = ctxWith(null);
  const start = { lon: 25, lat: 35 };
  const p1 = { lon: 25.001, lat: 35 }; // ≈ 91 m east
  const p2 = { lon: 25.001, lat: 35.001 };

  it("plans the route as soon as the order is given, before the unit sets off", () => {
    const w = sent(ctx, landUnit("a", start), p1, p2);
    const [first, second] = w.units[0]!.orders;
    expect(first).toMatchObject({ id: "o1", next: 0, path: [start, p1], blocked: false });
    // The second leg starts where the first one ends.
    expect(second).toMatchObject({ id: "o2", next: 0, path: [p1, p2] });
    expect(types(w)).toEqual(["command"]);
  });

  it("carries out queued orders in turn and reports each one done", () => {
    const w = sent(ctx, landUnit("a", start), p1, p2);
    runTicks(w, [movement], ctx, 200);
    const u = w.units[0]!;
    expect(u.position).toEqual(p2);
    expect(u.orders).toEqual([]);
    const done = w.events.filter((e) => e.type === "orderCompleted").map((e) => e.payload);
    expect(done).toEqual([
      { unit: "a", order: "o1", remaining: 1, blocked: false },
      { unit: "a", order: "o2", remaining: 0, blocked: false },
    ]);
  });

  it("gives time left over at a stop to the next order", () => {
    // Open ground at 5 m/s: one 5 s tick covers 25 m, so 10 m to the first stop and 15 m on toward the next.
    const near = interpolateGreatCircle(start, p1, 10 / distanceM(start, p1));
    const w = sent(ctx, landUnit("a", start), near, p2);
    runTicks(w, [movement], ctx, 1);
    expect(distanceM(near, w.units[0]!.position)).toBeCloseTo(15, 6);
  });

  it("adds orders after the ones the unit already has", () => {
    const w = sent(ctx, landUnit("a", start), p1);
    applyCommand(w, ctx, { kind: "addOrders", unit: "a", orders: [{ kind: "move", to: p2 }] });
    expect(w.units[0]!.orders.map((o) => o.path)).toEqual([
      [start, p1],
      [p1, p2],
    ]);
  });

  it("holds when its orders are cleared", () => {
    const w = sent(ctx, landUnit("a", start), { lon: 25.1, lat: 35 });
    runTicks(w, [movement], ctx, 3);
    applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [] });
    const stopped = { ...w.units[0]!.position };
    runTicks(w, [movement], ctx, 20);
    expect(w.units[0]!.position).toEqual(stopped);
  });

  it("replans from where the unit is when its orders are replaced", () => {
    const w = sent(ctx, landUnit("a", start), { lon: 25.1, lat: 35 });
    runTicks(w, [movement], ctx, 3);
    const here = { ...w.units[0]!.position };
    applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: p2 }] });
    expect(w.units[0]!.orders[0]!.path[0]).toEqual(here);
    runTicks(w, [movement], ctx, 200);
    expect(w.units[0]!.position).toEqual(p2);
  });

  it("rejects commands for unknown units or with bad positions, without throwing", () => {
    const w = createWorld({ seed: 1, units: [landUnit("a", start)] });
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "nobody", orders: [] })).toBe(false);
    expect(applyCommand(w, ctx, { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: { lon: Number.NaN, lat: 0 } }] })).toBe(false);
    expect(types(w)).toEqual(["commandRejected", "commandRejected"]);
    expect(w.units[0]!.orders).toEqual([]);
  });

  it("reports a blocked route when the order starts and stops at the closest reachable point", () => {
    const grid = makeGrid(20, 10, { terrain: (c) => (c >= 15 ? TerrainClass.Water : TerrainClass.Open) });
    const gctx = ctxWith(grid);
    const w = sent(gctx, landUnit("a", at(grid, 3, 5)), at(grid, 18, 5));
    expect(w.units[0]!.orders[0]!.blocked).toBe(true);
    runTicks(w, [movement], gctx, 1);
    expect(w.events.find((e) => e.type === "routeBlocked")).toMatchObject({ tick: 0, payload: { unit: "a", order: "o1" } });
    runTicks(w, [movement], gctx, 2000);
    expect(w.units[0]!.position).toEqual(at(grid, 14, 5));
    expect(w.events.at(-1)).toMatchObject({ type: "orderCompleted", payload: { remaining: 0, blocked: true } });
  });
});

import { describe, expect, it } from "vitest";
import { createWorld, distanceM, interpolateGreatCircle, movement, runTicks, type UnitState } from "../src";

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

describe("movement system", () => {
  const mover: UnitState = {
    id: "a1",
    side: "attacker",
    name: "Mover",
    position: { lon: 25, lat: 35 },
    destination: { lon: 25.1, lat: 35 },
    speedKph: 36, // 10 m/s → 50 m per 5 s tick
  };
  const holder: UnitState = { id: "d1", side: "defender", name: "Holder", position: { lon: 25.05, lat: 35.05 } };

  it("moves at the given speed", () => {
    const w = createWorld({ seed: 1, units: [mover, holder] });
    const start = w.units[0]!.position;
    runTicks(w, [movement], 10);
    expect(distanceM(start, w.units[0]!.position)).toBeCloseTo(500, 3);
    expect(w.units[1]!.position).toEqual(holder.position);
  });

  it("stops exactly at the destination and emits one arrival event", () => {
    const w = createWorld({ seed: 1, units: [mover] });
    const totalM = distanceM(mover.position, mover.destination!);
    const ticksNeeded = Math.ceil(totalM / 50);
    runTicks(w, [movement], ticksNeeded + 20);
    const u = w.units[0]!;
    expect(u.position).toEqual(mover.destination);
    expect(u.destination).toBeUndefined();
    const arrivals = w.events.filter((e) => e.type === "arrived");
    expect(arrivals).toHaveLength(1);
    expect(arrivals[0]!.payload).toEqual({ unit: "a1" });
    expect(arrivals[0]!.tick).toBe(ticksNeeded - 1);
  });
});

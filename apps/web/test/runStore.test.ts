import { describe, expect, it } from "vitest";
import { describeEvent } from "../src/run/describeEvent";
import { remainingLonLats } from "../src/run/routes";
import { mergePaths } from "../src/state/runStore";

const p = (lon: number) => ({ lon, lat: 0 });
const unit = (orders: { id: string; next?: number }[]) => ({
  orders: orders.map((o) => ({ id: o.id, to: p(9), blocked: false, next: o.next ?? 0 })),
});

describe("route bookkeeping in the UI", () => {
  it("keeps routes it already has, adds new ones and drops finished ones", () => {
    const a = [p(0), p(1)];
    const b = [p(1), p(2)];
    const first = mergePaths({}, { units: [unit([{ id: "o1" }, { id: "o2" }])], paths: { o1: a, o2: b } });
    expect(first).toEqual({ o1: a, o2: b });
    // Nothing new: the same object comes back, so nothing redraws.
    expect(mergePaths(first, { units: [unit([{ id: "o1" }, { id: "o2" }])], paths: {} })).toBe(first);
    // o1 finished.
    expect(mergePaths(first, { units: [unit([{ id: "o2" }])], paths: {} })).toEqual({ o2: b });
  });

  it("draws the rest of the current route, then the queued ones without repeating their start", () => {
    const paths = { o1: [p(0), p(1), p(2), p(3)], o2: [p(3), p(4)] };
    expect(remainingLonLats(unit([{ id: "o1" }, { id: "o2" }]), paths)).toEqual([p(1), p(2), p(3), p(4)]);
    expect(remainingLonLats(unit([{ id: "o1", next: 3 }, { id: "o2" }]), paths)).toEqual([p(3), p(4)]);
  });
});

describe("event log wording", () => {
  const name = (id: unknown) => `Unit ${String(id)}`;
  const ev = (type: string, payload: Record<string, unknown>) => ({ tick: 0, time: 0, type, payload });

  it("describes orders and arrivals", () => {
    expect(describeEvent(ev("command", { command: { kind: "setOrders", unit: "a", orders: [] } }), name)).toBe("Unit a ordered to hold");
    expect(describeEvent(ev("command", { command: { kind: "setOrders", unit: "a", orders: [{ kind: "move", to: p(1) }] } }), name)).toBe(
      "Unit a given new orders",
    );
    expect(describeEvent(ev("command", { command: { kind: "addOrders", unit: "a", orders: [] } }), name)).toBe("Unit a: stop added");
    expect(describeEvent(ev("orderCompleted", { unit: "a", remaining: 1 }), name)).toBe("Unit a reached a stop");
    expect(describeEvent(ev("orderCompleted", { unit: "a", remaining: 0 }), name)).toBe("Unit a reached its destination");
    expect(describeEvent(ev("orderCompleted", { unit: "a", remaining: 0, blocked: true }), name)).toBe("Unit a stopped at the closest point it can reach");
  });

  it("describes sightings", () => {
    expect(describeEvent(ev("contactGained", { side: "attacker", unit: "d" }), name)).toBe("Attacker spotted Unit d");
    expect(describeEvent(ev("contactLost", { side: "defender", unit: "a" }), name)).toBe("Defender lost sight of Unit a");
  });
});

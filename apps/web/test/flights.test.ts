import type { FlightState } from "@whatifsim/sim";
import { describe, expect, it } from "vitest";
import { airbaseLabel, airbasesOf, atBase, flightLabelSuffix, flightStatusText, formatDuration, formatStores } from "../src/run/flights";
import type { OrderView, UnitView } from "../src/workers/protocol";

const base = { lon: 24, lat: 35 };
const flightState = (status: FlightState["status"], extra: Partial<FlightState> = {}): FlightState => ({
  base,
  status,
  cruiseKph: 900,
  enduranceSeconds: 10000,
  fuelSeconds: 10000,
  returnReason: null,
  readyAt: 0,
  altitudeM: null,
  ...extra,
});
const order = (kind: OrderView["kind"], extra: Partial<OrderView> = {}): OrderView => ({
  id: "o1",
  kind,
  target: null,
  engaged: false,
  onStation: false,
  laying: false,
  landing: false,
  ship: null,
  troops: null,
  boarding: false,
  to: base,
  blocked: false,
  next: 0,
  ...extra,
});
const flight = (id: string, side: UnitView["side"], f: FlightState | null, orders: OrderView[] = []) =>
  ({ id, side, name: id.toUpperCase(), flight: f, orders, stores: [], readyAt: null }) as unknown as UnitView;

describe("flights in the UI", () => {
  it("knows when a flight is on the ground", () => {
    expect(atBase({ flight: flightState("ready") })).toBe(true);
    expect(atBase({ flight: flightState("turnaround") })).toBe(true);
    expect(atBase({ flight: flightState("airborne") })).toBe(false);
    expect(atBase({ flight: flightState("returning") })).toBe(false);
    expect(atBase({ flight: null })).toBe(false);
    expect(atBase({})).toBe(false);
  });

  it("says where a flight is in its sortie", () => {
    const text = (f: FlightState, orders: OrderView[] = []) => flightStatusText(flight("f", "attacker", f, orders));
    expect(text(flightState("ready"))).toBe("On the ground, ready to fly");
    expect(flightStatusText({ ...flight("f", "attacker", flightState("ready")), readyAt: 5400 })).toBe("On the ground, not ready until H+01:30:00");
    expect(text(flightState("turnaround", { readyAt: 7200 }))).toBe("Being refuelled and rearmed, ready at H+02:00:00");
    expect(text(flightState("airborne"), [order("patrol")])).toBe("Flying to its patrol station");
    expect(text(flightState("airborne"), [order("patrol", { onStation: true })])).toBe("On its patrol station");
    expect(text(flightState("airborne"), [order("attack")])).toBe("Flying to its target");
    expect(text(flightState("airborne"), [order("land")])).toBe("Flying to the landing zone");
    expect(text(flightState("airborne"), [order("land", { landing: true })])).toBe("Setting troops down");
    expect(text(flightState("airborne"), [order("pickup")])).toBe("Flying to pick up troops");
    expect(text(flightState("airborne"), [order("pickup", { boarding: true })])).toBe("Taking troops aboard");
    expect(text(flightState("airborne"), [order("attack", { engaged: true })])).toBe("Attacking");
    expect(text(flightState("returning", { returnReason: "fuel" }))).toBe("Returning to base: low on fuel");
    expect(text(flightState("returning", { returnReason: "weapons" }))).toBe("Returning to base: weapons used up");
    expect(text(flightState("returning", { returnReason: "orders" }))).toBe("Returning to base");
    expect(flightLabelSuffix({ flight: flightState("returning", { returnReason: "fuel" }) })).toBe(" (low fuel, returning)");
    expect(flightLabelSuffix({ flight: flightState("airborne") })).toBe("");
    expect(flightLabelSuffix({ flight: null })).toBe("");
  });

  it("formats flying time and weapons left", () => {
    expect(formatDuration(42 * 60)).toBe("42 min");
    expect(formatDuration(10000)).toBe("2 h 47 min");
    expect(formatDuration(-5)).toBe("0 min");
    expect(formatStores({ stores: [] })).toBe("None");
    expect(formatStores({ stores: [{ weapon: "aam", name: "AAM", rounds: 12, full: 16 }] })).toBe("AAM: 12 of 16");
  });

  it("groups flights by side and base, and labels a base with the flights on the ground there", () => {
    const other = { lon: 26, lat: 35 };
    const units = [
      flight("a1", "attacker", flightState("ready")),
      flight("a2", "attacker", flightState("turnaround", { readyAt: 3600 })),
      flight("a3", "attacker", flightState("airborne")),
      { ...flight("a4", "attacker", flightState("ready")), readyAt: 1800 },
      flight("d1", "defender", flightState("ready", { base: other })),
      { ...flight("tank", "attacker", null) },
    ];
    const bases = airbasesOf({ units });
    expect(bases).toEqual([
      { side: "attacker", name: "Attacker airbase", position: base, flights: ["a1", "a2", "a3", "a4"] },
      { side: "defender", name: "Defender airbase", position: other, flights: ["d1"] },
    ]);
    expect(airbaseLabel(bases[0]!, { units })).toBe("Attacker airbase\nA1: ready\nA2: ready at H+01:00:00\nA4: not ready until H+00:30:00");
    expect(airbaseLabel(bases[1]!, { units: [] })).toBe("Defender airbase");
  });

  it("names the scenario's airbases, also those with no flight there yet", () => {
    const units = [flight("a1", "attacker", flightState("ready"))];
    const known = [
      { side: "attacker" as const, name: "Souda", position: base },
      { side: "defender" as const, name: "Kastelli", position: { lon: 25.3, lat: 35.2 } },
    ];
    expect(airbasesOf({ units }, known)).toEqual([
      { side: "attacker", name: "Souda", position: base, flights: ["a1"] },
      { side: "defender", name: "Kastelli", position: { lon: 25.3, lat: 35.2 }, flights: [] },
    ]);
  });
});

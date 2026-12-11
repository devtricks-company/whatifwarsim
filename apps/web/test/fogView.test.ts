import type { SimEvent } from "@whatifsim/sim";
import { describe, expect, it } from "vitest";
import { circle } from "../src/globe/SensorRingLayer";
import { eventInView, minefieldLabel, minefieldVisible, missileVisible, nameInView, unitSight } from "../src/run/fogView";
import { bestSensor, formatSensors } from "../src/run/sensorView";
import type { SimSnapshot } from "../src/workers/protocol";

const p = (lon: number) => ({ lon, lat: 0 });
const snapshot = {
  contacts: {
    attacker: [{ unit: "d1", position: p(1), firstSeen: 0, lastSeen: 30, inSight: true }],
    defender: [{ unit: "a1", position: p(2), firstSeen: 0, lastSeen: 60, inSight: false }],
  },
} as unknown as SimSnapshot;
const a1 = { id: "a1", side: "attacker" as const, name: "Attacker armour", targetClass: "heavy-armor" as const };
const a2 = { id: "a2", side: "attacker" as const, name: "Attacker recon", targetClass: "light-armor" as const };
const d1 = { id: "d1", side: "defender" as const, name: "Defender infantry", targetClass: "infantry" as const };

describe("fog of war view", () => {
  it("shows everything to the spectator", () => {
    for (const u of [a1, a2, d1]) expect(unitSight(snapshot, "all", u)).toEqual({ kind: "known" });
  });

  it("shows a side its own units, the enemies it sees, and where it last saw the others", () => {
    expect(unitSight(snapshot, "attacker", a1)).toEqual({ kind: "known" });
    expect(unitSight(snapshot, "attacker", d1)).toMatchObject({ kind: "inSight", contact: { unit: "d1" } });
    expect(unitSight(snapshot, "defender", a1)).toMatchObject({ kind: "lastKnown", contact: { position: p(2), lastSeen: 60 } });
    expect(unitSight(snapshot, "defender", a2)).toEqual({ kind: "hidden" });
  });

  it("draws no flight while it is on the ground at its base, in any view", () => {
    const flight = (status: "ready" | "airborne" | "returning" | "turnaround") => ({ ...a1, flight: { status } as never });
    for (const view of ["all", "attacker", "defender"] as const) {
      expect(unitSight(snapshot, view, flight("ready"))).toEqual({ kind: "hidden" });
      expect(unitSight(snapshot, view, flight("turnaround"))).toEqual({ kind: "hidden" });
    }
    expect(unitSight(snapshot, "attacker", flight("airborne"))).toEqual({ kind: "known" });
    expect(unitSight(snapshot, "defender", flight("returning"))).toMatchObject({ kind: "lastKnown" });
  });

  it("names spotted enemies by what they look like", () => {
    expect(nameInView("all", d1)).toBe("Defender infantry");
    expect(nameInView("attacker", d1)).toBe("enemy infantry");
    expect(nameInView("defender", a1)).toBe("enemy heavy armour");
    expect(nameInView("attacker", a1)).toBe("Attacker armour");
  });

  it("keeps the other side's sightings and orders out of a side's log", () => {
    const sides: Record<string, string> = { a1: "attacker", d1: "defender" };
    const sideOf = (id: unknown) => sides[String(id)];
    const ev = (type: string, payload: Record<string, unknown>): SimEvent => ({ tick: 0, time: 0, type, payload });
    const events = [
      ev("contactGained", { side: "attacker", unit: "d1" }),
      ev("contactGained", { side: "defender", unit: "a1" }),
      ev("command", { command: { kind: "setOrders", unit: "d1", orders: [] } }),
      ev("orderCompleted", { unit: "a1", order: "o1", remaining: 0 }),
      ev("routeBlocked", { unit: "d1", order: "o2" }),
      ev("fireOpened", { unit: "a1", target: "d1", indirect: false }),
      ev("losses", { unit: "d1", lost: { tank: 1 }, by: ["a1"] }),
      ev("unitDestroyed", { unit: "d1" }),
      ev("tookOff", { unit: "a1" }),
      ev("returning", { unit: "d1", reason: "fuel" }),
      ev("landed", { unit: "d1", readyAt: 60 }),
      ev("ammoOut", { unit: "a1", weapon: "gun" }),
      ev("resupplyStarted", { unit: "d1", by: "d2" }),
      ev("command", { command: { kind: "setAi", side: "defender", enabled: true } }),
      ev("command", { command: { kind: "setOrders", unit: "d1", orders: [] }, by: "ai", reason: "return" }),
    ];
    const kept = (view: "all" | "attacker" | "defender") => events.filter((e) => eventInView(e, view, sideOf)).map((e) => events.indexOf(e));
    expect(kept("all")).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
    // Both sides know about the fire between them and about units destroyed; only the defender counts its own losses.
    // Each side follows only its own flights and its own supplies; who plays which side is known to both.
    expect(kept("attacker")).toEqual([0, 3, 5, 7, 8, 11, 13]);
    expect(kept("defender")).toEqual([1, 2, 4, 5, 6, 7, 9, 10, 12, 13, 14]);
  });

  it("tells a side about the enemy's missiles only once it spots them, and always about its own", () => {
    const sides: Record<string, string> = { a1: "attacker", d1: "defender" };
    const sideOf = (id: unknown) => sides[String(id)];
    const ev = (type: string, payload: Record<string, unknown>): SimEvent => ({ tick: 0, time: 0, type, payload });
    const about = { missile: "m1", unit: "a1", target: "d1" };
    const events = [
      ev("missilesLaunched", { ...about, weapon: "asm", count: 4 }),
      ev("missilesSpotted", { ...about, side: "defender", count: 4 }),
      ev("missilesShotDown", { ...about, count: 3, left: 1, by: ["d1"] }),
      ev("missilesArrived", { ...about, count: 1, hits: 1 }),
      ev("missilesLost", { ...about, count: 1, reason: "target" }),
    ];
    const kept = (view: "all" | "attacker" | "defender") => events.filter((e) => eventInView(e, view, sideOf)).map((e) => events.indexOf(e));
    expect(kept("all")).toEqual([0, 1, 2, 3, 4]);
    expect(kept("attacker")).toEqual([0, 2, 3, 4]);
    expect(kept("defender")).toEqual([1, 2, 3]);

    expect(missileVisible("all", { side: "attacker", spotted: false })).toBe(true);
    expect(missileVisible("attacker", { side: "attacker", spotted: false })).toBe(true);
    expect(missileVisible("defender", { side: "attacker", spotted: false })).toBe(false);
    expect(missileVisible("defender", { side: "attacker", spotted: true })).toBe(true);
  });

  it("keeps landings, and the troops lost with a ship, to the side they belong to", () => {
    const sides: Record<string, string> = { a1: "attacker", a2: "attacker", d1: "defender" };
    const sideOf = (id: unknown) => sides[String(id)];
    const ev = (type: string, payload: Record<string, unknown>): SimEvent => ({ tick: 0, time: 0, type, payload });
    const events = [
      ev("unitLanded", { unit: "a1", ship: "a2", at: p(1) }),
      ev("orderCompleted", { unit: "a2", order: "o1", remaining: 0, blocked: true, outcome: "landed", count: 1 }),
      ev("losses", { unit: "a1", lost: { tank: 4 }, by: ["d1"], aboard: "a2" }),
      ev("unitDestroyed", { unit: "a1", aboard: "a2" }),
      ev("unitDestroyed", { unit: "a2" }),
    ];
    const kept = (view: "all" | "attacker" | "defender") => events.filter((e) => eventInView(e, view, sideOf)).map((e) => events.indexOf(e));
    expect(kept("all")).toEqual([0, 1, 2, 3, 4]);
    expect(kept("attacker")).toEqual([0, 1, 2, 3, 4]);
    // The defender sees the ship it sank go down, not who was aboard.
    expect(kept("defender")).toEqual([4]);
  });

  it("shows a side its own minefields, and the enemy's once found, without how many mines are left", () => {
    expect(minefieldVisible("all", { side: "defender", discovered: false })).toBe(true);
    expect(minefieldVisible("defender", { side: "defender", discovered: false })).toBe(true);
    expect(minefieldVisible("attacker", { side: "defender", discovered: false })).toBe(false);
    expect(minefieldVisible("attacker", { side: "defender", discovered: true })).toBe(true);
    expect(minefieldLabel("all", { side: "defender", mines: 24 })).toBe("Defender minefield: 24 mines");
    expect(minefieldLabel("defender", { side: "defender", mines: 1 })).toBe("Minefield: 1 mine");
    expect(minefieldLabel("attacker", { side: "defender", mines: 24 })).toBe("Enemy minefield");

    const sides: Record<string, string> = { a1: "attacker", d1: "defender" };
    const sideOf = (id: unknown) => sides[String(id)];
    const ev = (type: string, payload: Record<string, unknown>): SimEvent => ({ tick: 0, time: 0, type, payload });
    const events = [
      ev("orderCompleted", { unit: "d1", order: "o1", remaining: 0, blocked: false, outcome: "laid", field: "f1", count: 24 }),
      ev("mineStrike", { unit: "a1", field: "f1", hits: 1, lost: 1 }),
      ev("minefieldFound", { field: "f1", side: "attacker", by: "a1", how: "strike" }),
      ev("rerouted", { unit: "a1", order: "o2", field: "f1" }),
      ev("minesSwept", { field: "f1", units: ["a1"], count: 1, left: 22 }),
      ev("minefieldCleared", { field: "f1", side: "defender", discovered: true }),
      ev("minefieldCleared", { field: "f2", side: "defender", discovered: false }),
    ];
    const kept = (view: "all" | "attacker" | "defender") => events.filter((e) => eventInView(e, view, sideOf)).map((e) => events.indexOf(e));
    expect(kept("all")).toEqual([0, 1, 2, 3, 4, 5, 6]);
    // The side that laid the field does not see the enemy set its mines off or sweep them.
    expect(kept("defender")).toEqual([0, 5, 6]);
    expect(kept("attacker")).toEqual([1, 2, 3, 4, 5]);
  });
});

describe("sensor display", () => {
  it("finds the longest-ranged sensor and lists them all", () => {
    const unit = { sensors: [{ name: "Eyes", rangeM: 2000 }, { name: "Optics", rangeM: 4500 }] };
    expect(bestSensor(unit)).toEqual({ name: "Optics", rangeM: 4500 });
    expect(bestSensor({ sensors: [] })).toBeNull();
    expect(formatSensors(unit)).toBe("Eyes, 2 km; Optics, 4.5 km");
    expect(formatSensors({ sensors: [] })).toBe("None");
  });

  it("draws the sensor ring at the right distance all the way round", () => {
    const c = { lon: 25, lat: 35 };
    const ring = circle(c, 8000, 36);
    expect(ring).toHaveLength(37);
    const R = 6_371_008.8;
    const rad = Math.PI / 180;
    for (const q of ring) {
      const h = Math.sin(((q.lat - c.lat) * rad) / 2) ** 2 + Math.cos(c.lat * rad) * Math.cos(q.lat * rad) * Math.sin(((q.lon - c.lon) * rad) / 2) ** 2;
      expect(2 * R * Math.asin(Math.sqrt(h))).toBeCloseTo(8000, 3);
    }
    expect(ring[0]!.lon).toBeCloseTo(ring[36]!.lon, 9);
  });
});

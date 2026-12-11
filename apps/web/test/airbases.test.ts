import { SYSTEMS, step } from "@whatifsim/sim";
import { beforeEach, describe, expect, it } from "vitest";
import { SIM_RULES } from "../src/run/simRules";
import {
  airbaseAt,
  airbaseSpot,
  AT_H_HOUR,
  buildWorld,
  demoScenario,
  flightsAt,
  forceProblems,
  withAirbaseMoved,
  withAirbaseRemoved,
  withAvailability,
  withNewAirbase,
  withNewUnit,
  type ScenarioUnit,
} from "../src/scenario";
import { scenarioOf, useScenarioStore } from "../src/state/scenarioStore";
import { cell, coastalGrid } from "./fixtures";

const unit = (units: readonly ScenarioUnit[], id: string) => units.find((u) => u.id === id)!;
const ATTACKER_FLIGHTS = ["a-fighters", "a-strike", "a-helos", "a-gunships"];

describe("airbases", () => {
  const grid = coastalGrid();

  it("go on the land next to where the water was clicked, but not out at sea", () => {
    expect(airbaseSpot(cell(20, 3), grid)).toEqual({ ok: true, position: cell(20, 4) });
    expect(airbaseSpot(cell(20, 0), grid)).toEqual({ ok: false, reason: "Airbases go on land: click on land." });
  });

  it("are picked by clicking their mark, or close by, and only the side's own", () => {
    const airbases = withNewAirbase(withNewAirbase([], "attacker", cell(10, 6)), "attacker", cell(12, 6));
    expect(airbases.map((b) => [b.id, b.name])).toEqual([
      ["a-airbase-1", "Attacker airbase 1"],
      ["a-airbase-2", "Attacker airbase 2"],
    ]);
    // A click on a mark picks it wherever the point lands.
    expect(airbaseAt(airbases, "attacker", cell(30, 6), ["a-airbase-2"])?.id).toBe("a-airbase-2");
    // A cell (2.2 km) north of the first, 4.2 km from the second.
    expect(airbaseAt(airbases, "attacker", cell(10, 5))?.id).toBe("a-airbase-1");
    expect(airbaseAt(airbases, "attacker", cell(20, 6))).toBeNull();
    expect(airbaseAt(airbases, "defender", cell(10, 6), ["a-airbase-1"])).toBeNull();
  });

  it("take their flights along when moved, and away when removed", () => {
    const s = demoScenario(null);
    expect(s.airbases.map((b) => b.id)).toEqual(["a-airbase", "d-airbase"]);
    expect(flightsAt(s.units, "a-airbase").map((u) => u.id)).toEqual(ATTACKER_FLIGHTS);
    for (const id of ATTACKER_FLIGHTS) expect(unit(s.units, id).position).toEqual(s.airbases[0]!.position);

    const moved = withAirbaseMoved(s.units, s.airbases, "a-airbase", cell(8, 6));
    expect(moved.airbases[0]!.position).toEqual(cell(8, 6));
    for (const id of ATTACKER_FLIGHTS) expect(unit(moved.units, id).position).toEqual(cell(8, 6));
    expect(unit(moved.units, "d-fighters").position).toEqual(s.airbases[1]!.position);

    const removed = withAirbaseRemoved(s.units, s.airbases, "a-airbase");
    expect(removed.airbases.map((b) => b.id)).toEqual(["d-airbase"]);
    expect(removed.units.filter((u) => u.side === "attacker" && u.airbase !== null)).toEqual([]);
    expect(removed.units.length).toBe(s.units.length - ATTACKER_FLIGHTS.length);
  });
});

describe("problems with airbases", () => {
  const grid = coastalGrid();
  const s = demoScenario(grid);

  it("flag a flight not based at one of its side's airbases", () => {
    const units = s.units.map((u) => (u.id === "a-strike" ? { ...u, airbase: "d-airbase" } : u));
    expect(forceProblems({ ...s, units }, grid).map((p) => p.message)).toEqual([
      "Attacker strike aircraft has no airbase: move it to one of the attacker's airbases.",
    ]);
  });

  it("flag an airbase outside its side's zone or in the water", () => {
    const airbases = s.airbases.map((b) => (b.id === "d-airbase" ? { ...b, position: cell(2, 7) } : b));
    expect(forceProblems({ ...s, airbases }, grid).map((p) => p.message)).toEqual([
      "Defender airbase lies outside the defender's deploy zone.",
      "Defender airbase lies in the water.",
    ]);
  });
});

describe("when units join the fight", () => {
  const ctx = { grid: null, ...SIM_RULES };

  it("is H-hour for a new unit, until set otherwise", () => {
    const units = withNewUnit([], "attacker", "generic-tank-platoon", cell(10, 6));
    expect(units[0]!.available).toEqual(AT_H_HOUR);
    expect(withAvailability(units, "a-1", { kind: "arrives", at: 5400 })[0]!.available).toEqual({ kind: "arrives", at: 5400 });
  });

  it("builds into the world: units not ready hold their H-hour orders, and reinforcements wait with theirs", () => {
    const s = demoScenario(null);
    let units = withAvailability(s.units, "a-armour", { kind: "ready", at: 1800 });
    units = withAvailability(units, "a-helos", { kind: "arrives", at: 3600 });
    units = withAvailability(units, "a-recon", { kind: "arrives", at: 600 });
    const world = buildWorld({ ...s, units }, ctx);
    const armour = world.units.find((u) => u.id === "a-armour")!;
    expect(armour.readyAt).toBe(1800);
    expect(armour.orders.map((o) => o.kind)).toEqual(["move"]);
    expect(world.units.some((u) => u.id === "a-helos" || u.id === "a-recon")).toBe(false);
    expect(world.reinforcements.map((r) => [r.unit.id, r.arrivesAt, r.orders.map((o) => o.kind), r.unit.embarked.map((e) => e.id)])).toEqual([
      ["a-recon", 600, ["move"], []],
      ["a-helos", 3600, [], ["a-air-assault"]],
    ]);
    // The helicopters arrive at their airbase.
    expect(world.reinforcements[1]!.unit.flight!.base).toEqual(s.airbases[0]!.position);
  });

  it("brings a reinforcement in at its time, setting off on its orders", () => {
    const s = demoScenario(null);
    const world = buildWorld({ ...s, units: withAvailability(s.units, "a-recon", { kind: "arrives", at: 600 }) }, ctx);
    while (world.time <= 600) step(world, SYSTEMS, ctx);
    const recon = world.units.find((u) => u.id === "a-recon")!;
    expect(recon.orders.map((o) => o.kind)).toEqual(["move"]);
    expect(recon.position).not.toEqual(unit(s.units, "a-recon").position);
    expect(world.events.filter((e) => e.type === "arrived").map((e) => [e.time, e.payload!.unit])).toEqual([[600, "a-recon"]]);
  });
});

const initial = useScenarioStore.getState();

describe("scenario store: airbases and timing", () => {
  beforeEach(() => useScenarioStore.setState(initial, true));
  const store = () => useScenarioStore.getState();

  it("adds an airbase inside its side's zone, then bases a new flight at it", () => {
    store().startPlacing({ kind: "newAirbase", side: "defender" });
    store().placeAt({ lon: 24.7, lat: 35.2 });
    expect(store().forcesNotice).toBe("Place it inside the defender's deploy zone.");
    store().placeAt({ lon: 25.25, lat: 35.25 });
    expect(store().airbases.at(-1)).toEqual({ id: "d-airbase-1", side: "defender", name: "Defender airbase 1", position: { lon: 25.25, lat: 35.25 } });
    expect(store()).toMatchObject({ placing: null, forcesFrom: "custom" });

    store().startPlacing({ kind: "new", side: "defender", template: "generic-fighter-flight" });
    store().placeAt({ lon: 25.1, lat: 35.1 });
    expect(store().forcesNotice).toBe("Click one of the defender's airbases to base the flight there.");
    store().placeAt({ lon: 25.1, lat: 35.1 }, [], ["d-airbase-1"]);
    expect(unit(store().units, "d-1")).toMatchObject({ name: "Defender fighter flight 1", airbase: "d-airbase-1", position: { lon: 25.25, lat: 35.25 } });
  });

  it("asks for an airbase first when the side has none", () => {
    store().removeAirbase("d-airbase");
    expect(store().units.some((u) => u.id === "d-fighters")).toBe(false);
    store().startPlacing({ kind: "new", side: "defender", template: "generic-fighter-flight" });
    store().placeAt({ lon: 25.25, lat: 35.25 });
    expect(store().forcesNotice).toBe("The defender has no airbase yet: add one first.");
  });

  it("moves an airbase with its flights, and a flight to another airbase", () => {
    store().startPlacing({ kind: "moveAirbase", airbase: "a-airbase" });
    store().placeAt({ lon: 24.65, lat: 35.2 });
    for (const id of ATTACKER_FLIGHTS) expect(unit(store().units, id).position).toEqual({ lon: 24.65, lat: 35.2 });

    store().startPlacing({ kind: "newAirbase", side: "attacker" });
    store().placeAt({ lon: 24.8, lat: 35.3 });
    store().startPlacing({ kind: "move", unit: "a-strike" });
    store().placeAt({ lon: 24.801, lat: 35.3 });
    expect(unit(store().units, "a-strike")).toMatchObject({ airbase: "a-airbase-1", position: { lon: 24.8, lat: 35.3 } });
  });

  it("sets when a unit joins the fight, and keeps it in the scenario", () => {
    store().setAvailability("a-armour", { kind: "ready", at: 2700 });
    expect(unit(scenarioOf(store()).units, "a-armour").available).toEqual({ kind: "ready", at: 2700 });
    expect(store().forcesFrom).toBe("custom");
  });
});

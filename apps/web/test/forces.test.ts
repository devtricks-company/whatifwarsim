import { cellIndexAt, TerrainClass, type BBox, type TheaterGrid } from "@whatifsim/geo";
import { beforeEach, describe, expect, it } from "vitest";
import { deriveTheater } from "../src/editor/targetArea";
import {
  boardingProblem,
  DEFAULT_DEMO_AREA,
  defaultZones,
  demoScenario,
  forceProblems,
  INVENTORIES,
  inZone,
  moreAvailable,
  ownedPlatforms,
  platformsInUse,
  spotFor,
  withNewUnit,
  withUnitAboard,
  withUnitMoved,
  withUnitRemoved,
  type Scenario,
  type ScenarioUnit,
} from "../src/scenario";
import { theaterBox, useScenarioStore } from "../src/state/scenarioStore";

/** A grid over `bbox`, 40 × 15 cells, with sea along its north, south and west edges (rows 0–3 and 11–14, columns 0–4). */
function coastalGrid(bbox: BBox = DEFAULT_DEMO_AREA): TheaterGrid {
  const cols = 40;
  const rows = 15;
  const terrain = Array.from({ length: cols * rows }, (_, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    return r < 4 || r > 10 || c < 5 ? TerrainClass.Water : TerrainClass.Open;
  }) as TerrainClass[];
  return {
    bbox: { ...bbox },
    cols,
    rows,
    cellSizeM: 1800,
    terrain,
    road: new Array<number>(cols * rows).fill(0),
    elevation: new Array<number>(cols * rows).fill(10),
    attribution: [],
  };
}

/** Centre of a cell of a 40 × 15 grid over `bbox`. */
function cell(col: number, row: number, bbox: BBox = DEFAULT_DEMO_AREA) {
  return { lon: bbox.west + ((col + 0.5) / 40) * (bbox.east - bbox.west), lat: bbox.north - ((row + 0.5) / 15) * (bbox.north - bbox.south) };
}

const unit = (units: readonly ScenarioUnit[], id: string) => units.find((u) => u.id === id)!;

describe("inventories", () => {
  it("bundles two made-up sample countries", () => {
    expect(INVENTORIES.map((i) => [i.country, i.name])).toEqual([
      ["XSA", "Sample Country A"],
      ["XSB", "Sample Country B"],
    ]);
    expect(ownedPlatforms("XSB")!.get("generic-mbt")).toBe(40);
    // Not limited: no country, or no inventory data for it.
    expect(ownedPlatforms(null)).toBeNull();
    expect(ownedPlatforms("GRC")).toBeNull();
  });

  it("counts the platforms a side uses, the units aboard included, and what is left to field", () => {
    const { units } = demoScenario(null);
    const used = platformsInUse(units, "attacker");
    // The armoured company's 14 tanks; the air assault company aboard the helicopters adds its 9 squads to the mech infantry's 9.
    expect(used.get("generic-mbt")).toBe(14);
    expect(used.get("generic-infantry-squad")).toBe(18);
    const owned = ownedPlatforms("XSB");
    // 40 tanks, 14 in use: one more armoured company (14), six more tank platoons (4 each).
    expect(moreAvailable("generic-armor-company", owned, used)).toBe(1);
    expect(moreAvailable("generic-tank-platoon", owned, used)).toBe(6);
    expect(moreAvailable("generic-amphibious-group", owned, used)).toBe(0);
    expect(moreAvailable("generic-amphibious-group", null, used)).toBe(Number.POSITIVE_INFINITY);
  });
});

describe("deploy zones", () => {
  it("split the theater between the sides, west for the attacker", () => {
    const theater = deriveTheater(DEFAULT_DEMO_AREA, 50).theater;
    const zones = defaultZones(DEFAULT_DEMO_AREA, theater);
    expect(zones.attacker).toMatchObject({ west: theater.west, south: theater.south, north: theater.north });
    expect(zones.attacker.east).toBeCloseTo(24.6 + 0.4 * 0.8);
    expect(zones.defender.west).toBeCloseTo(24.6 + 0.45 * 0.8);
    expect(zones.defender.east).toBe(theater.east);
  });

  it("hold every demo unit, so the demo has nothing to fix, with and without a sea", () => {
    for (const grid of [null, coastalGrid()]) {
      const scenario = demoScenario(grid);
      for (const u of scenario.units) expect(inZone(scenario.zones[u.side], u.position)).toBe(true);
      expect(forceProblems(scenario, grid)).toEqual([]);
    }
    expect(demoScenario(coastalGrid()).units.some((u) => u.id === "a-amphib")).toBe(true);
  });
});

describe("placing a unit", () => {
  const grid = coastalGrid();

  it("puts a land unit on the land next to where the water was clicked, but not out at sea", () => {
    const spot = spotFor("generic-tank-platoon", cell(20, 3), grid);
    expect(spot).toEqual({ ok: true, position: expect.anything() });
    if (spot.ok) expect(cellIndexAt(grid, spot.position)).toBe(4 * 40 + 20);
    expect(spotFor("generic-tank-platoon", cell(20, 0), grid)).toEqual({ ok: false, reason: "Land units go on land: click on land." });
  });

  it("puts a ship on the water next to the shore, not inland, and only on a baked theater", () => {
    const spot = spotFor("generic-frigate", cell(20, 4), grid);
    expect(spot.ok && grid.terrain[cellIndexAt(grid, spot.position)]).toBe(TerrainClass.Water);
    expect(spotFor("generic-frigate", cell(20, 7), grid)).toEqual({ ok: false, reason: "Ships go on the water: click on the sea." });
    expect(spotFor("generic-frigate", cell(20, 1), null).ok).toBe(false);
  });

  it("bases a flight wherever it is put", () => {
    expect(spotFor("generic-fighter-flight", cell(20, 0), grid)).toEqual({ ok: true, position: cell(20, 0) });
  });
});

describe("starting aboard", () => {
  const units = demoScenario(coastalGrid()).units;

  it("takes land units onto landing ships while there is room", () => {
    const amphib = unit(units, "a-amphib");
    // Marines (402.8 t) and tanks (240 t) aboard: 557.2 t of the two ships' 1,200 t left.
    expect(boardingProblem(amphib, "generic-mech-infantry-company")).toBeNull();
    const fuller = withUnitAboard(withNewUnit(units, "attacker", "generic-mech-infantry-company", cell(10, 6)), "a-1", "a-amphib");
    expect(unit(fuller, "a-amphib").aboard.map((a) => a.id)).toEqual(["a-marines", "a-marine-tanks", "a-1"]);
    expect(boardingProblem(unit(fuller, "a-amphib"), "generic-tank-platoon")).toBe("It weighs 240 t, and Attacker amphibious group has room for 154.4 t more.");
  });

  it("puts on helicopters only what one of them can lift", () => {
    const helos = unit(units, "a-helos");
    expect(boardingProblem(helos, "generic-tank-platoon")).toBe("Its heaviest vehicle (60 t) is more than one craft of Attacker assault helicopters can lift (4 t).");
    expect(boardingProblem(helos, "generic-air-assault-company")).toBe("It weighs 10.8 t, and Attacker assault helicopters has room for 5.2 t more.");
    expect(boardingProblem({ ...helos, aboard: [] }, "generic-air-assault-company")).toBeNull();
    expect(boardingProblem(helos, "generic-fighter-flight")).toBe("Only land units can start aboard.");
    expect(boardingProblem(unit(units, "a-ships"), "generic-tank-platoon")).toBe("Attacker surface group carries no troops.");
  });
});

describe("editing the forces", () => {
  const units = demoScenario(null).units;

  it("adds a unit with a free id and a new name, waiting for orders", () => {
    const more = withNewUnit(withNewUnit(units, "defender", "generic-tank-platoon", cell(30, 6)), "defender", "generic-tank-platoon", cell(31, 6));
    expect(more.slice(-2).map((u) => [u.id, u.name, u.orders])).toEqual([
      ["d-1", "Defender tank platoon 1", []],
      ["d-2", "Defender tank platoon 2", []],
    ]);
  });

  it("brings a unit ashore from its carrier, and puts one aboard, dropping orders that named it", () => {
    const ashore = withUnitMoved(units, "a-air-assault", cell(10, 6));
    expect(unit(ashore, "a-helos").aboard).toEqual([]);
    expect(unit(ashore, "a-air-assault")).toMatchObject({ side: "attacker", template: "generic-air-assault-company", position: cell(10, 6), orders: [] });
    const picking = ashore.map((u) => (u.id === "a-helos" ? { ...u, orders: [{ kind: "pickup" as const, troops: "a-air-assault" }] } : u));
    const back = withUnitAboard(picking, "a-air-assault", "a-helos");
    expect(unit(back, "a-helos")).toMatchObject({ aboard: [{ id: "a-air-assault" }], orders: [] });
    expect(back.some((u) => u.id === "a-air-assault")).toBe(false);
  });

  it("removes a carrier with the units aboard it, and orders that named a removed unit", () => {
    expect(allIds(withUnitRemoved(units, "a-helos"))).not.toContain("a-air-assault");
    const attacking = units.map((u) => (u.id === "a-armour" ? { ...u, orders: [...u.orders, { kind: "attack" as const, target: "d-sam" }] } : u));
    const left = withUnitRemoved(attacking, "d-sam");
    expect(unit(left, "a-armour").orders.map((o) => o.kind)).toEqual(["move"]);
    expect(withUnitRemoved(units, "a-air-assault").find((u) => u.id === "a-helos")!.aboard).toEqual([]);
  });
});

function allIds(units: readonly ScenarioUnit[]): string[] {
  return units.flatMap((u) => [u.id, ...u.aboard.map((a) => a.id)]);
}

describe("problems with the forces", () => {
  const grid = coastalGrid();
  const scenario = demoScenario(grid);
  const moved = (id: string, to: { lon: number; lat: number }): Scenario => ({ ...scenario, units: withUnitMoved(scenario.units, id, to) });

  it("flags units in the wrong place: in the water, on dry land, outside the zone, or ships with no theater", () => {
    expect(forceProblems(moved("a-armour", cell(8, 1)), grid).map((p) => p.message)).toEqual(["Attacker armour stands in the water."]);
    expect(forceProblems(moved("a-ships", cell(8, 7)), grid).map((p) => p.message)).toEqual(["Attacker surface group is on dry land."]);
    // Alongside a quay is fine.
    expect(forceProblems(moved("a-ships", cell(8, 4)), grid)).toEqual([]);
    expect(forceProblems(moved("d-sam", cell(2, 7)), grid).map((p) => p.message)).toContain("Defender SAM battery stands outside the defender's deploy zone.");
    expect(forceProblems(scenario, null).filter((p) => p.message.includes("needs a baked theater")).length).toBe(6);
  });

  it("flags a side that fields more than its country owns", () => {
    const sides = { attacker: { country: "XSB", controller: "player" as const }, defender: { country: "XSA", controller: "computer" as const } };
    expect(forceProblems({ ...scenario, sides }, grid).map((p) => p.message)).toEqual([
      "The attacker's forces use 4 × Generic attack aircraft; Sample Country B has 0.",
      "The attacker's forces use 2 × Generic landing ship; Sample Country B has 0.",
      "The defender's forces use 4 × Generic coastal missile launcher vehicle; Sample Country A has 0.",
      "The defender's forces use 1 × Generic coastal surveillance radar vehicle; Sample Country A has 0.",
    ]);
    // The other way round, both fit.
    const fitting = { attacker: { ...sides.attacker, country: "XSA" }, defender: { ...sides.defender, country: "XSB" } };
    expect(forceProblems({ ...scenario, sides: fitting }, grid)).toEqual([]);
  });
});

const initial = useScenarioStore.getState();

describe("scenario store: placing forces", () => {
  beforeEach(() => useScenarioStore.setState(initial, true));
  const store = () => useScenarioStore.getState();

  it("places a new unit only inside its side's deploy zone, then leaves the forces where they are", () => {
    store().startPlacing({ kind: "new", side: "defender", template: "generic-tank-platoon" });
    store().placeAt({ lon: 24.7, lat: 35.2 });
    expect(store().forcesNotice).toBe("Place it inside the defender's deploy zone.");
    expect(store().placing).not.toBeNull();
    store().placeAt({ lon: 25.25, lat: 35.2 });
    expect(unit(store().units, "d-1")).toMatchObject({ name: "Defender tank platoon 1", position: { lon: 25.25, lat: 35.2 } });
    expect(store()).toMatchObject({ placing: null, forcesNotice: null, forcesFrom: "custom" });

    // A new target area moves only the deploy zones: hand-made forces stay put (and now stand outside them).
    const area = { west: 30, south: 40, east: 31, north: 40.4 };
    store().finishDrawing({ bbox: area });
    expect(unit(store().units, "d-1").position).toEqual({ lon: 25.25, lat: 35.2 });
    expect(store().zones).toEqual(defaultZones(area, store().theater!.theater));
    store().resetToDemoForces();
    expect(store().units).toEqual(demoScenario(null, area).units);
    expect(store().forcesFrom).toBe("demo");
  });

  it("puts a land unit aboard a friendly carrier clicked on, if there is room", () => {
    store().startPlacing({ kind: "new", side: "attacker", template: "generic-air-assault-company" });
    // Clicked where the fighters and the helicopters share their airbase.
    const base = unit(store().units, "a-helos").position;
    store().placeAt(base, ["a-fighters", "a-helos"]);
    expect(store().forcesNotice).toBe("It weighs 10.8 t, and Attacker assault helicopters has room for 5.2 t more.");
    store().removeUnit("a-air-assault");
    store().placeAt(base, ["a-fighters", "a-helos"]);
    expect(unit(store().units, "a-helos").aboard.map((a) => [a.id, a.name])).toEqual([["a-1", "Attacker air assault infantry company 1"]]);
  });

  it("refuses a new unit the side's country has none left for", () => {
    store().setSideCountry("defender", "XSB");
    store().startPlacing({ kind: "new", side: "defender", template: "generic-strike-flight" });
    store().placeAt({ lon: 25.25, lat: 35.2 });
    expect(store().forcesNotice).toBe("Sample Country B has none left of what this unit needs.");
    expect(store().units).toEqual(initial.units);
  });

  it("draws a deploy zone inside the theater, and refuses one too small", () => {
    const theater = theaterBox(store());
    store().startZoneDrawing("attacker");
    store().finishZoneDrawing({ west: theater.west - 5, south: 35.1, east: 24.9, north: theater.north + 5 });
    expect(store().zones.attacker).toEqual({ west: theater.west, south: 35.1, east: 24.9, north: theater.north });
    expect(store().forcesFrom).toBe("custom");
    store().startZoneDrawing("defender");
    store().finishZoneDrawing({ west: 25, south: 35.2, east: 25.001, north: 35.201 });
    expect(store().forcesNotice).toContain("Drag a larger box");
    expect(store().zones.defender).toEqual(initial.zones.defender);
  });

  it("puts the demo forces on the baked terrain while they are untouched", () => {
    const area = DEFAULT_DEMO_AREA;
    store().finishDrawing({ bbox: area });
    store().bakeFinished(coastalGrid(store().theater!.theater));
    expect(store().units.some((u) => u.id === "a-amphib")).toBe(true);
    for (const u of store().units) expect(inZone(store().zones[u.side], u.position)).toBe(true);
  });
});

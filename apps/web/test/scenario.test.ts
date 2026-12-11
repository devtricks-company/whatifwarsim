import { TerrainClass, type BBox, type TheaterGrid } from "@whatifsim/geo";
import { hashState, runTicks, SYSTEMS } from "@whatifsim/sim";
import { beforeEach, describe, expect, it } from "vitest";
import { doctrineFor, SIM_RULES } from "../src/run/simRules";
import { buildWorld, COUNTRIES, country, countryName, demoScenario, sideLabel, type Scenario } from "../src/scenario";
import { scenarioOf, useScenarioStore } from "../src/state/scenarioStore";

const ctx = { grid: null, ...SIM_RULES };

describe("countries", () => {
  it("lists the 193 UN member states, the two observer states, Kosovo and Taiwan, by name, once each", () => {
    expect(COUNTRIES).toHaveLength(197);
    expect(new Set(COUNTRIES.map((c) => c.code)).size).toBe(197);
    for (const c of COUNTRIES) expect(c.code).toMatch(/^[A-Z]{3}$/);
    const names = COUNTRIES.map((c) => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
    expect(country("GRC")).toEqual({ code: "GRC", name: "Greece" });
    expect([country("VAT"), country("PSE"), country("XKX"), country("TWN")].every(Boolean)).toBe(true);
    // Territories field no forces of their own.
    expect(country("GUM")).toBeUndefined();
  });

  it("labels a side by its role, and its country if it has one", () => {
    expect(sideLabel("attacker", { country: "TUR" })).toBe("Attacker (Türkiye)");
    expect(sideLabel("defender", { country: null })).toBe("Defender");
    expect(sideLabel("defender", { country: "XSB" })).toBe("Defender (Sample Country B)");
    expect(sideLabel("defender", undefined)).toBe("Defender");
    expect(countryName("ZZZ")).toBe("ZZZ");
  });
});

describe("building a run's world from a scenario", () => {
  it("gives the computer the sides it plays, by their doctrines, and nothing else", () => {
    const scenario = demoScenario(null);
    const positional = doctrineFor("defender", "positional-defence").model;
    expect(buildWorld(scenario, ctx).ai).toEqual({ attacker: null, defender: { doctrine: positional, posts: {}, nextThink: 0 } });
    scenario.sides.attacker.controller = "computer";
    scenario.sides.attacker.doctrine = "rapid-advance";
    scenario.sides.defender.controller = "player";
    const rapid = doctrineFor("attacker", "rapid-advance").model;
    expect(rapid).toMatchObject({ name: "Rapid advance", posture: "attack" });
    expect(buildWorld(scenario, ctx).ai).toEqual({ attacker: { doctrine: rapid, posts: {}, nextThink: 0 }, defender: null });
    // A doctrine the data no longer has: the side's default.
    scenario.sides.attacker.doctrine = "gone";
    expect(buildWorld(scenario, ctx).ai.attacker!.doctrine.name).toBe("Deliberate attack");
  });

  it("gives each unit its orders for H-hour, and logs the ones the engine refuses", () => {
    const scenario = demoScenario(null);
    const strike = scenario.units.find((u) => u.id === "a-strike")!;
    // A strike flight cannot land troops: it has none aboard, and no lift.
    strike.orders = [{ kind: "land", to: { lon: 25, lat: 35.2 } }];
    const world = buildWorld(scenario, ctx);
    expect(world.units.find((u) => u.id === "a-armour")!.orders.map((o) => o.kind)).toEqual(["move"]);
    expect(world.units.find((u) => u.id === "a-strike")!.orders).toEqual([]);
    const rejected = world.events.filter((e) => e.type === "commandRejected");
    expect(rejected).toHaveLength(1);
    expect(rejected[0]!.payload).toMatchObject({ command: { kind: "setOrders", unit: "a-strike" } });
  });

  it("puts the units aboard into their carrier, not among the units", () => {
    const world = buildWorld(demoScenario(null), ctx);
    expect(world.units.some((u) => u.id === "a-air-assault")).toBe(false);
    const helos = world.units.find((u) => u.id === "a-helos")!;
    expect(helos.embarked.map((u) => [u.id, u.side, u.name])).toEqual([["a-air-assault", "attacker", "Attacker air assault infantry"]]);
  });

  it("is plain data: a scenario that went through JSON gives the very same run", () => {
    const scenario = demoScenario(null);
    const copy = JSON.parse(JSON.stringify(scenario)) as Scenario;
    expect(copy).toEqual(scenario);
    const a = buildWorld(scenario, ctx);
    const b = buildWorld(copy, ctx);
    runTicks(a, SYSTEMS, ctx, 600);
    runTicks(b, SYSTEMS, ctx, 600);
    expect(hashState(b)).toBe(hashState(a));
  });
});

/** A grid over `bbox` with sea along its north, south and west edges. */
function coastalGrid(bbox: BBox): TheaterGrid {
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
    cellSizeM: 4000,
    terrain,
    road: new Array<number>(cols * rows).fill(0),
    elevation: new Array<number>(cols * rows).fill(10),
    attribution: [],
  };
}

const initial = useScenarioStore.getState();

describe("scenario store: sides and forces", () => {
  beforeEach(() => useScenarioStore.setState(initial, true));

  it("starts with the demo's sides and forces in central Crete", () => {
    const s = useScenarioStore.getState();
    expect(s.sides).toEqual({
      attacker: { country: null, controller: "player", doctrine: "deliberate-attack" },
      defender: { country: null, controller: "computer", doctrine: "positional-defence" },
    });
    expect(s.units).toEqual(demoScenario(null).units);
    expect(scenarioOf(s)).toEqual({ ...demoScenario(null), marginKm: s.marginKm });
  });

  it("sets each side's country, who plays it and the computer's doctrine for it", () => {
    const s = useScenarioStore.getState();
    s.setSideCountry("attacker", "GRC");
    s.setSideController("defender", "player");
    s.setSideCountry("defender", "TUR");
    s.setSideCountry("attacker", null);
    s.setSideDoctrine("attacker", "rapid-advance");
    s.setSideDoctrine("defender", "mobile-defence");
    expect(useScenarioStore.getState().sides).toEqual({
      attacker: { country: null, controller: "player", doctrine: "rapid-advance" },
      defender: { country: "TUR", controller: "player", doctrine: "mobile-defence" },
    });
  });

  it("places the demo forces again in a new target area, and on the baked terrain once it is current", () => {
    const area = { west: 30, south: 40, east: 31, north: 40.4 };
    const s = useScenarioStore.getState();
    s.finishDrawing({ bbox: area });
    const units = useScenarioStore.getState().units;
    expect(units).toEqual(demoScenario(null, area).units);
    expect(units.find((u) => u.id === "a-armour")!.position.lon).toBeGreaterThan(area.west);

    const grid = coastalGrid(useScenarioStore.getState().theater!.theater);
    s.bakeFinished(grid);
    const baked = useScenarioStore.getState().units;
    expect(baked).toEqual(demoScenario(grid, area).units);
    expect(baked.filter((u) => u.id.endsWith("naval-base"))).toHaveLength(2);

    // A new margin makes the bake stale: the forces go back to straight-line placement, without ships.
    s.setMarginKm(useScenarioStore.getState().marginKm + 10);
    expect(useScenarioStore.getState().units).toEqual(demoScenario(null, area).units);
  });
});

import { cellIndexAt, TerrainClass, type TheaterGrid } from "@whatifsim/geo";
import { commandsFromEvents, distanceM, embarkedWeightT, liftCapacityT, runTicks, step, SYSTEMS, type SimContext } from "@whatifsim/sim";
import { describe, expect, it } from "vitest";
import { buildWorld, DEFAULT_DEMO_AREA, demoScenario, highGround, largestSea, nearestLand, nearestOpenWater } from "../src/scenario";
import { doctrineFor, SIM_RULES } from "../src/run/simRules";

/** The demo area as a grid with sea along the north, south and west edges. */
function coastalGrid(): TheaterGrid {
  const cols = 40;
  const rows = 15;
  const terrain = Array.from({ length: cols * rows }, (_, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    return r < 4 || r > 10 || c < 5 ? TerrainClass.Water : TerrainClass.Open;
  }) as TerrainClass[];
  return {
    bbox: { ...DEFAULT_DEMO_AREA },
    cols,
    rows,
    cellSizeM: 1800,
    terrain,
    road: new Array<number>(cols * rows).fill(0),
    elevation: new Array<number>(cols * rows).fill(10),
    attribution: [],
  };
}

/** The demo preset's world at H-hour on the context's grid. */
const demoWorld = (ctx: SimContext) => buildWorld(demoScenario(ctx.grid), ctx);

const onLand = (grid: TheaterGrid, p: { lon: number; lat: number }) => grid.terrain[cellIndexAt(grid, p)] !== TerrainClass.Water;

describe("demo preset", () => {
  it("places every land unit and every destination on land, and ships on the water, when there is a grid", () => {
    const grid = coastalGrid();
    const world = demoWorld({ grid, ...SIM_RULES });
    // The landing force's marines and tanks are aboard its ships, and the air assault infantry aboard its helicopters, not among the units.
    expect(world.units).toHaveLength(25);
    const bases = world.units.filter((u) => u.id.endsWith("naval-base")).map((u) => u.position);
    const alongside = (p: { lon: number; lat: number }) => bases.some((b) => b.lon === p.lon && b.lat === p.lat);
    for (const u of world.units) {
      // Flights start at their airbase, outside the area.
      if (u.flight) continue;
      const ship = u.mobility === "sea";
      // A ship may start alongside its naval base, on the quay.
      if (!(ship && alongside(u.position))) expect(onLand(grid, u.position)).toBe(!ship);
      for (const o of u.orders) {
        // A landing ship's troops go ashore; it stops at the water's edge.
        const ashore = o.kind === "land";
        expect(onLand(grid, o.to)).toBe(!ship || ashore);
        expect(o.blocked).toBe(ashore);
      }
    }
  });

  it("puts each side's ships on the open sea nearest its own side, with a naval base on the coast by them", () => {
    const grid = coastalGrid();
    const world = demoWorld({ grid, ...SIM_RULES });
    const unit = (id: string) => world.units.find((u) => u.id === id)!;
    expect(unit("a-ships")).toMatchObject({ side: "attacker", mobility: "sea", heightM: 30 });
    expect(unit("a-ships").elements[0]!.count).toBe(2);
    expect(unit("d-frigate")).toMatchObject({ side: "defender", mobility: "sea" });
    expect(unit("a-ships").position.lon).toBeLessThan(unit("d-frigate").position.lon);
    // The attacker's ships sail for the defender's frigate; the defender's wait for the computer's orders.
    expect(unit("a-ships").orders[0]).toMatchObject({ kind: "move", to: unit("d-frigate").position });
    expect(unit("d-frigate").orders).toEqual([]);
    for (const [ships, base] of [
      ["a-ships", "a-naval-base"],
      ["d-frigate", "d-naval-base"],
    ] as const) {
      expect(unit(base)).toMatchObject({ mobility: null, cargo: 3000 });
      expect(onLand(grid, unit(base).position)).toBe(true);
      expect(distanceM(unit(base).position, unit(ships).position)).toBeLessThan(2 * grid.cellSizeM * Math.SQRT2 + 1);
    }
  });

  it("sends the defender's minelayer from its base to lay a field across the attacker's approach, and keeps the attacker's minehunters at their base", () => {
    const ctx = { grid: coastalGrid(), ...SIM_RULES };
    const world = demoWorld(ctx);
    const unit = (id: string) => world.units.find((u) => u.id === id)!;
    const layer = unit("d-minelayer");
    expect(layer.position).toEqual(unit("d-naval-base").position);
    expect(layer.orders.map((o) => o.kind)).toEqual(["layMines", "move"]);
    const at = layer.orders[0]!.to;
    const d = unit("d-frigate").position;
    const a = unit("a-ships").position;
    // On the attacker's way in, close to the defender's frigate.
    expect(distanceM(d, at) + distanceM(at, a)).toBeLessThan(distanceM(d, a) * 1.01);
    expect(distanceM(d, at)).toBeLessThan(distanceM(d, a) * 0.2);
    expect(layer.orders[1]!.to).toEqual(d);
    expect(unit("a-mcm")).toMatchObject({ side: "attacker", mobility: "sea", orders: [], position: unit("a-naval-base").position });
    expect(unit("a-mcm").elements[0]).toMatchObject({ count: 2, sweepPerHour: 4 });

    runTicks(world, SYSTEMS, ctx, 3600 / world.tickSeconds);
    // The whole field is down before the attacker fires its first missile.
    const laid = world.events.find((e) => e.type === "orderCompleted" && e.payload?.outcome === "laid")!;
    expect(laid.payload).toMatchObject({ unit: "d-minelayer", field: "f1", count: 24 });
    expect(laid.time).toBeLessThan(world.events.find((e) => e.type === "missilesLaunched")!.time);
    expect(world.minefields[0]).toMatchObject({ side: "defender", radiusM: 1500, position: at });
  });

  it("sends the attacker's amphibious group at H-hour to land a marine company and a tank platoon in the middle of the line", () => {
    const ctx = { grid: coastalGrid(), ...SIM_RULES };
    const world = demoWorld(ctx);
    const unit = (id: string) => world.units.find((u) => u.id === id)!;
    const group = unit("a-amphib");
    expect(group).toMatchObject({ side: "attacker", mobility: "sea", targetClass: "surface-ship" });
    expect(group.embarked.map((u) => [u.id, u.side, u.position])).toEqual([
      ["a-marines", "attacker", group.position],
      ["a-marine-tanks", "attacker", group.position],
    ]);
    expect(embarkedWeightT(group)).toBeLessThanOrEqual(liftCapacityT(group));
    // Beside the attacker's frigates.
    expect(distanceM(group.position, unit("a-ships").position)).toBeLessThan(5 * ctx.grid.cellSizeM);
    const order = group.orders[0]!;
    expect(group.orders.map((o) => o.kind)).toEqual(["land"]);
    // In front of the gap between the defender's infantry and armour: no further from either than they are from each other.
    const [infantry, armour] = [unit("d-infantry").position, unit("d-armour").position];
    expect(Math.max(distanceM(order.to, infantry), distanceM(order.to, armour))).toBeLessThan(distanceM(infantry, armour));

    runTicks(world, SYSTEMS, ctx, (4 * 3600) / world.tickSeconds);
    const landed = world.events.filter((e) => e.type === "unitLanded").map((e) => e.payload!.unit);
    expect(landed).toEqual(["a-marines", "a-marine-tanks"]);
    expect(world.events.find((e) => e.type === "orderCompleted" && e.payload?.unit === "a-amphib")!.payload).toMatchObject({ outcome: "landed", count: 2 });
    expect(distanceM(unit("a-marines").position, order.to)).toBeLessThan(ctx.grid.cellSizeM);
  });

  it("adds fast attack craft ahead of the attacker's frigates and a coastal missile battery by the defender's base", () => {
    const grid = coastalGrid();
    const world = demoWorld({ grid, ...SIM_RULES });
    const unit = (id: string) => world.units.find((u) => u.id === id)!;
    expect(unit("a-fac")).toMatchObject({ side: "attacker", mobility: "sea", targetClass: "small-boat", signature: "low", heightM: 12 });
    expect(unit("a-fac").elements[0]!.count).toBe(3);
    expect(unit("a-fac").orders[0]).toMatchObject({ kind: "move", to: unit("d-frigate").position });
    expect(distanceM(unit("a-fac").position, unit("d-frigate").position)).toBeLessThan(distanceM(unit("a-ships").position, unit("d-frigate").position));
    expect(unit("d-coastal")).toMatchObject({ side: "defender", mobility: "wheeled" });
    expect(unit("d-coastal").elements.map((e) => [e.platform, e.count])).toEqual([
      ["generic-coastal-missile-launcher", 4],
      ["generic-coastal-radar", 1],
    ]);
    expect(distanceM(unit("d-coastal").position, unit("d-naval-base").position)).toBeLessThanOrEqual(5000);
  });

  it("has the fast attack craft fire first at sea, and the coastal battery make the defender's coast deadly", () => {
    const ctx = { grid: coastalGrid(), ...SIM_RULES };
    const world = demoWorld(ctx);
    runTicks(world, SYSTEMS, ctx, (4 * 3600) / world.tickSeconds);
    const payloads = (type: string) => world.events.filter((e) => e.type === type).map((e) => e.payload!);
    const launched = payloads("missilesLaunched");
    // Small and low on radar, the boats see the frigate before it sees them: the attacker fires first, boats and frigates together.
    const first = launched.filter((p) => p.target === "d-frigate" && launched.indexOf(p) < 2).map((p) => p.unit);
    expect(first.sort()).toEqual(["a-fac", "a-ships"]);
    expect(launched.filter((p) => p.unit === "d-coastal").length).toBeGreaterThan(0);
    const fired = launched.reduce((n, p) => n + Number(p.count), 0);
    const shotDown = payloads("missilesShotDown").reduce((n, p) => n + Number(p.count), 0);
    expect(shotDown).toBeGreaterThan(0);
    expect(shotDown).toBeLessThan(fired);
    expect(payloads("missilesArrived").some((p) => p.unit === "d-coastal" && Number(p.hits) > 0)).toBe(true);
    expect(world.missiles).toEqual([]);
  });

  it("finds the highest ground near a point, leaving out the point's own cell", () => {
    const grid = coastalGrid();
    const hill = { ...grid, elevation: grid.elevation.map((e, i) => (i === 6 * grid.cols + 37 ? 250 : e)) };
    const base = nearestLand(grid, { lon: DEFAULT_DEMO_AREA.east, lat: 35.29 });
    const top = highGround(hill, base, 6000)!;
    expect(cellIndexAt(hill, top)).toBe(6 * grid.cols + 37);
    // On flat ground: the land cell next to it.
    expect(distanceM(highGround(grid, base, 6000)!, base)).toBeLessThanOrEqual(grid.cellSizeM * Math.SQRT2 + 1);
    expect(highGround(grid, base, 100)).toBeNull();
  });

  it("finds the largest sea, and none in a grid without enough water", () => {
    const grid = coastalGrid();
    const sea = largestSea(grid)!;
    expect(sea.reduce((n, x) => n + x, 0)).toBe(355);
    // Open water: every neighbour is sea too.
    const p = nearestOpenWater(grid, sea, { lon: DEFAULT_DEMO_AREA.west, lat: 35.2 });
    expect(onLand(grid, p)).toBe(false);
    const dry = { ...grid, terrain: grid.terrain.map((t, i) => (i === 0 ? t : TerrainClass.Open)) };
    expect(largestSea(dry)).toBeNull();
    expect(demoWorld({ grid: dry, ...SIM_RULES }).units).toHaveLength(16);
  });

  it("starts the attackers with orders, both fighter flights on patrol, and leaves the rest waiting", () => {
    const world = demoWorld({ grid: null, ...SIM_RULES });
    const ordered = Object.fromEntries(world.units.map((u) => [u.id, u.orders.map((o) => o.kind).join()]));
    expect(ordered).toEqual({
      "a-armour": "move",
      "a-recon": "move",
      "a-infantry": "move",
      "a-artillery": "",
      "d-armour": "",
      "d-infantry": "",
      "d-sam": "",
      "a-supply": "",
      "a-depot": "",
      "d-supply": "",
      "d-depot": "",
      "a-fighters": "patrol",
      "a-strike": "",
      "a-helos": "",
      "a-gunships": "",
      "d-fighters": "patrol",
    });
    expect(new Set(world.units.map((u) => u.mobility))).toEqual(new Set(["tracked", "wheeled", null]));
  });

  it("bases each side's flights outside the area, beyond its own edge", () => {
    const world = demoWorld({ grid: null, ...SIM_RULES });
    const bases = Object.fromEntries(world.units.filter((u) => u.flight).map((u) => [u.id, u.flight!.base.lon]));
    expect(bases["a-fighters"]).toBe(bases["a-strike"]);
    expect(bases["a-helos"]).toBe(bases["a-strike"]);
    expect(bases["a-gunships"]).toBe(bases["a-strike"]);
    expect(bases["a-fighters"]!).toBeLessThan(DEFAULT_DEMO_AREA.west);
    expect(bases["d-fighters"]!).toBeGreaterThan(DEFAULT_DEMO_AREA.east);
    for (const u of world.units) if (u.flight) expect(u.position).toEqual(u.flight.base);
  });

  it("builds each unit from a unit template's platforms", () => {
    const world = demoWorld({ grid: null, ...SIM_RULES });
    const recon = world.units.find((u) => u.id === "a-recon")!;
    expect(recon).toMatchObject({ mobility: "wheeled", maxSpeedKph: 90, targetClass: "light-armor", signature: "low" });
    expect(recon.sensors).toEqual([expect.objectContaining({ rangeM: 8000, lineOfSight: true })]);
    const count = (id: string) => world.units.find((u) => u.id === id)!.elements.reduce((n, e) => n + e.count, 0);
    expect([count("a-armour"), count("a-recon"), count("a-infantry"), count("a-artillery"), count("d-armour"), count("d-infantry")]).toEqual([14, 4, 23, 6, 4, 23]);
    expect([count("d-sam"), count("a-fighters"), count("a-strike"), count("d-fighters")]).toEqual([4, 4, 4, 4]);
  });

  it("waits with an air assault company aboard the attacker's transport helicopters, flying low", () => {
    const world = demoWorld({ grid: null, ...SIM_RULES });
    const helos = world.units.find((u) => u.id === "a-helos")!;
    expect(helos.orders).toEqual([]);
    expect(helos.flight).toMatchObject({ status: "ready", altitudeM: 50 });
    expect(helos.embarked.map((u) => u.id)).toEqual(["a-air-assault"]);
    // Nine squads of 1.2 t: 10.8 t of the four helicopters' 16 t.
    expect(helos.embarked[0]!.elements).toEqual([expect.objectContaining({ count: 9, weightT: 1.2 })]);
    expect(world.units.find((u) => u.id === "a-gunships")!.flight).toMatchObject({ status: "ready", altitudeM: 50 });
    expect(world.units.find((u) => u.id === "a-strike")!.flight!.altitudeM).toBeNull();
  });

  it("parks each side's supply platoon within reach of its rearmost unit, and its depot near its own edge", () => {
    const world = demoWorld({ grid: null, ...SIM_RULES });
    const unit = (id: string) => world.units.find((u) => u.id === id)!;
    expect(distanceM(unit("a-supply").position, unit("a-artillery").position)).toBeLessThan(SIM_RULES.supply.rangeM);
    expect(distanceM(unit("d-supply").position, unit("d-sam").position)).toBeLessThan(SIM_RULES.supply.rangeM);
    expect(unit("a-supply")).toMatchObject({ cargo: 100, fuel: 1 });
    expect(unit("a-depot")).toMatchObject({ mobility: null, flight: null, cargo: 2000, fuel: null });
    expect(unit("a-depot").position.lon).toBeLessThan(unit("a-artillery").position.lon);
    expect(unit("d-depot").position.lon).toBeGreaterThan(unit("d-sam").position.lon);
  });

  it("hands the defender to the computer, which pulls its broken units back to the depot", () => {
    const ctx = { grid: null, ...SIM_RULES };
    const world = demoWorld(ctx);
    const doctrine = doctrineFor("defender", "positional-defence").model;
    expect(world.ai).toEqual({ attacker: null, defender: { doctrine, posts: {}, nextThink: 0 } });
    expect(commandsFromEvents(world.events)[0]).toEqual({ tick: 0, command: { kind: "setAi", side: "defender", enabled: true, doctrine } });
    runTicks(world, SYSTEMS, ctx, (3 * 3600) / world.tickSeconds);
    const withdrawn = world.events.filter((e) => e.type === "command" && e.payload?.by === "ai" && e.payload.reason === "withdraw");
    expect(withdrawn.length).toBeGreaterThan(0);
    for (const e of withdrawn) expect(e.payload!.about).toBe("d-depot");
  });

  it("lets the computer play the attacker too: with no plan, its attack takes both objectives and wins, faster when it is rapid", () => {
    const ctx = { grid: null, ...SIM_RULES };
    const run = (doctrine: string) => {
      const s = demoScenario(null);
      s.sides.attacker = { ...s.sides.attacker, controller: "computer", doctrine };
      s.phases = [];
      for (const u of s.units) if (u.side === "attacker") u.orders = [];
      const world = buildWorld(s, ctx);
      while (world.time < 8 * 3600 && !world.victory!.outcome) step(world, SYSTEMS, ctx);
      const advances = world.events.filter((e) => e.type === "command" && e.payload?.by === "ai" && e.payload.reason === "advance");
      return { outcome: world.victory!.outcome, advances: advances.length, firstOn: advances[0]?.payload!.about };
    };
    const deliberate = run("deliberate-attack");
    expect(deliberate.outcome).toMatchObject({ winner: "attacker", reason: "held" });
    // It goes first for Objective A, on the defender's infantry, the nearer of the two.
    expect(deliberate.firstOn).toBe("obj-1");
    const rapid = run("rapid-advance");
    expect(rapid.outcome).toMatchObject({ winner: "attacker", reason: "held" });
    expect(rapid.advances).toBeLessThan(deliberate.advances);
    expect(rapid.outcome!.time).toBeLessThan(deliberate.outcome!.time);
  });

  it("puts the defenders within range of the attacker's artillery", () => {
    const world = demoWorld({ grid: null, ...SIM_RULES });
    const guns = world.units.find((u) => u.id === "a-artillery")!;
    for (const id of ["d-armour", "d-infantry"]) {
      const d = distanceM(guns.position, world.units.find((u) => u.id === id)!.position);
      expect(d).toBeGreaterThan(3000);
      expect(d).toBeLessThan(24000);
    }
  });

  it("lets the two sides find and fight each other when the attack goes in", () => {
    const world = demoWorld({ grid: null, ...SIM_RULES });
    runTicks(world, SYSTEMS, { grid: null, ...SIM_RULES }, (6 * 3600) / world.tickSeconds);
    expect(world.events.some((e) => e.type === "contactGained" && e.payload?.side === "attacker")).toBe(true);
    expect(world.events.some((e) => e.type === "contactGained" && e.payload?.side === "defender")).toBe(true);
    const shooters = new Set(world.events.filter((e) => e.type === "fireOpened").map((e) => e.payload!.unit));
    expect(shooters.has("a-armour") && shooters.has("a-artillery")).toBe(true);
    expect(world.events.some((e) => e.type === "losses")).toBe(true);
  });

  it("has the two fighter flights meet in the air within minutes, while the SAM cannot reach the attacker's patrol", () => {
    const ctx = { grid: null, ...SIM_RULES };
    const world = demoWorld(ctx);
    runTicks(world, SYSTEMS, ctx, (20 * 60) / world.tickSeconds);
    const fired = (unit: string) => world.events.filter((e) => e.type === "fireOpened" && e.payload?.unit === unit).map((e) => e.payload!.target);
    expect(fired("a-fighters")).toContain("d-fighters");
    expect(fired("d-fighters")).toContain("a-fighters");
    expect(fired("d-sam")).toEqual([]);
    const flightLosses = world.events.filter((e) => e.type === "losses" && String(e.payload?.unit).endsWith("fighters"));
    expect(flightLosses.length).toBeGreaterThan(0);
  });

  it("leaves points that are already on land where they are", () => {
    const grid = coastalGrid();
    const land = { lon: 25.0, lat: 35.2 };
    expect(onLand(grid, land)).toBe(true);
    expect(nearestLand(grid, land)).toBe(land);
    expect(nearestLand(null, { lon: 0, lat: 0 })).toEqual({ lon: 0, lat: 0 });
  });
});

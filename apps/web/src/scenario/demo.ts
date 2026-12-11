import type { BBox, TheaterGrid } from "@whatifsim/geo";
import { distanceM, interpolateGreatCircle, SIDES, type GeoPoint, type SideId } from "@whatifsim/sim";
import { deriveTheater, MARGIN_KM } from "../editor/targetArea";
import { DEFAULT_DOCTRINE } from "../run/simRules";
import { highGround, largestSea, nearestCoast, nearestLand, nearestOpenWater } from "./placement";
import {
  AT_H_HOUR,
  DEFAULT_VICTORY,
  SCENARIO_FORMAT,
  type Scenario,
  type ScenarioAirbase,
  type ScenarioObjective,
  type ScenarioPhase,
  type ScenarioUnit,
  type SideSetup,
} from "./types";
import { coverPoints, defaultZones } from "./zones";

/** Where the demo forces stand until a target area is drawn: central Crete. */
export const DEFAULT_DEMO_AREA: BBox = { west: 24.6, south: 35.05, east: 25.4, north: 35.35 };

export const DEMO_SEED = 1;

/** Sides with no country; the player gives the attacker's orders and the computer the defender's. */
export function demoSides(): Record<SideId, SideSetup> {
  return {
    attacker: { country: null, controller: "player", doctrine: DEFAULT_DOCTRINE.attacker },
    defender: { country: null, controller: "computer", doctrine: DEFAULT_DOCTRINE.defender },
  };
}

/** The demo preset as a whole scenario: its sides, forces and deploy zones in `area` (central Crete if null), on `grid`. */
export function demoScenario(grid: TheaterGrid | null, area: BBox | null = null): Scenario {
  const at = area ?? DEFAULT_DEMO_AREA;
  const { units, airbases, objectives, phases, zones } = demoPlacement(at, deriveTheater(at, MARGIN_KM.default).theater, grid);
  return {
    format: SCENARIO_FORMAT,
    targetArea: area,
    marginKm: MARGIN_KM.default,
    sides: demoSides(),
    units,
    airbases,
    objectives,
    victory: { ...DEFAULT_VICTORY },
    phases,
    zones,
    seed: DEMO_SEED,
    assumptions: [],
  };
}

/**
 * The demo forces, airbases and objectives in `area` (in `theater`), on
 * `grid`, and deploy zones that hold the forces and airbases: the default
 * zones, grown where one of the side's units or airbases stands outside.
 */
export function demoPlacement(
  area: BBox,
  theater: BBox,
  grid: TheaterGrid | null,
): { units: ScenarioUnit[]; airbases: ScenarioAirbase[]; objectives: ScenarioObjective[]; phases: ScenarioPhase[]; zones: Record<SideId, BBox> } {
  const airbases = demoAirbases(area, grid);
  const objectives = demoObjectives(area, grid);
  const phases = demoPhases(objectives);
  const units = demoForces(area, grid, airbases);
  const zones = defaultZones(area, theater);
  for (const side of SIDES) {
    const points = [...units.filter((u) => u.side === side), ...airbases.filter((b) => b.side === side)].map((x) => x.position);
    zones[side] = coverPoints(zones[side], points);
  }
  return { units, airbases, objectives, phases, zones };
}

/**
 * The attacker's plan after its opening orders: once it holds Objective A,
 * its transport helicopters set the air assault infantry down on Objective B;
 * when they have, its recon pushes on to Objective B too.
 */
export function demoPhases(objectives: readonly ScenarioObjective[]): ScenarioPhase[] {
  const [a, b] = objectives;
  if (!a || !b) return [];
  return [
    {
      id: "a-phase-1",
      side: "attacker",
      name: "Air assault",
      start: { kind: "objectiveTaken", objective: a.id, delay: 0 },
      tasks: [{ unit: "a-helos", orders: [{ kind: "land", to: b.position }] }],
    },
    {
      id: "a-phase-2",
      side: "attacker",
      name: "Push on",
      start: { kind: "phase", phase: "a-phase-1", when: "ends", delay: 0 },
      tasks: [{ unit: "a-recon", orders: [{ kind: "move", to: b.position }] }],
    },
  ];
}

/**
 * The demo's objectives, 4 km across: the ground the defender's infantry
 * (south) and armour (north) hold at H-hour, which the attacker's infantry
 * and armour are sent to.
 */
export function demoObjectives(area: BBox, grid: TheaterGrid | null): ScenarioObjective[] {
  const at = (fx: number, fy: number): GeoPoint =>
    nearestLand(grid, { lon: area.west + fx * (area.east - area.west), lat: area.south + fy * (area.north - area.south) });
  return [
    { id: "obj-1", name: "Objective A", position: at(0.55, 0.35), radiusKm: 2 },
    { id: "obj-2", name: "Objective B", position: at(0.6, 0.6), radiusKm: 2 },
  ];
}

/** Each side's airbase: on the land nearest a point level with the middle of the area, 30 % of its width beyond the side's own edge. */
export function demoAirbases(area: BBox, grid: TheaterGrid | null): ScenarioAirbase[] {
  const at = (fx: number): GeoPoint => nearestLand(grid, { lon: area.west + fx * (area.east - area.west), lat: (area.south + area.north) / 2 });
  return [
    { id: "a-airbase", side: "attacker", name: "Attacker airbase", position: at(-0.3) },
    { id: "d-airbase", side: "defender", name: "Defender airbase", position: at(1.3) },
  ];
}

/**
 * Placeholder forces for trying out orders, fog of war, combat and air. The
 * attacker (an armoured company, a mechanised infantry company, a recon
 * platoon and an artillery battery) starts on the west side of the area: the
 * armour and infantry advance on the two defending units near the middle,
 * the recon screens ahead and the artillery stays back within range. The
 * defender (a tank platoon and a mechanised infantry company) holds, covered
 * by a SAM battery further back.
 *
 * Each side has a supply depot near its own edge of the area and a supply
 * platoon parked by its rearmost fighting unit (the attacker's artillery, the
 * defender's SAM battery), to refill fuel and ammunition; send the platoon to
 * the depot to reload it.
 *
 * In the air, each side has a fighter flight patrolling over its own half,
 * close enough for their missiles to reach each other; the attacker also has
 * a strike flight waiting at its base for the player to send it. Each side's
 * flights are based at its airbase (`airbases`: see `demoAirbases`).
 * Every unit is in place and ready at H-hour.
 *
 * At sea (only with a baked theater that has a sea of at least
 * `MIN_SEA_KM2`), each side has a naval base on the stretch of that sea's
 * coast nearest its own side, and its ships start on the open water off it:
 * the attacker's surface action group of two frigates and, a little ahead of
 * it, a squadron of three fast attack craft, all sent at H-hour toward the
 * defender's frigate, which waits off its own base. A coastal missile battery
 * covers the defender's base from the highest ground near it, where its radar
 * sees furthest out to sea, and its minelayer sails from the base at H-hour
 * to lay a field across the attacker's approach (`MINEFIELD_AT` of the way
 * from the defender's ships to the attacker's), then comes back to the water
 * off the base. The attacker's mine countermeasures group waits alongside its
 * own base for the player to send it. Its amphibious group, two landing ships
 * with a marine company and a tank platoon aboard, sets out with the frigates
 * at H-hour and lands them on the coast nearest the middle of the theater,
 * between the defender's infantry and armour; they then move on to that point.
 *
 * With a baked grid, every land unit and destination is moved onto the
 * nearest land, and ships onto open water.
 */
export function demoForces(area: BBox, grid: TheaterGrid | null, airbases: readonly ScenarioAirbase[] = demoAirbases(area, grid)): ScenarioUnit[] {
  const at = (fx: number, fy: number): GeoPoint => ({ lon: area.west + fx * (area.east - area.west), lat: area.south + fy * (area.north - area.south) });
  const point = (fx: number, fy: number) => nearestLand(grid, at(fx, fy));
  /** Based at the side's demo airbase. */
  const base = (side: SideId) => {
    const b = airbases.find((x) => x.side === side)!;
    return { position: b.position, airbase: b.id };
  };
  const a = (...args: UnitArgs) => unit("attacker", ...args);
  const d = (...args: UnitArgs) => unit("defender", ...args);
  const move = (to: GeoPoint) => ({ orders: [{ kind: "move" as const, to }] });
  const patrol = (to: GeoPoint) => ({ orders: [{ kind: "patrol" as const, to }] });

  return [
    a("a-armour", "Attacker armour", "generic-armor-company", point(0.08, 0.65), move(point(0.62, 0.62))),
    a("a-recon", "Attacker recon", "generic-recon-platoon", point(0.08, 0.45), move(point(0.45, 0.48))),
    a("a-infantry", "Attacker mech infantry", "generic-mech-infantry-company", point(0.1, 0.3), move(point(0.57, 0.37))),
    a("a-artillery", "Attacker artillery", "generic-artillery-battery", point(0.3, 0.5)),
    d("d-armour", "Defender armour", "generic-tank-platoon", point(0.6, 0.6)),
    d("d-infantry", "Defender mech infantry", "generic-mech-infantry-company", point(0.55, 0.35)),
    d("d-sam", "Defender SAM battery", "generic-sam-battery", point(0.72, 0.5)),
    a("a-supply", "Attacker supply platoon", "generic-supply-platoon", point(0.3, 0.53)),
    a("a-depot", "Attacker supply depot", "generic-supply-depot", point(0.03, 0.5)),
    d("d-supply", "Defender supply platoon", "generic-supply-platoon", point(0.72, 0.53)),
    d("d-depot", "Defender supply depot", "generic-supply-depot", point(0.97, 0.5)),
    flight(a("a-fighters", "Attacker fighters", "generic-fighter-flight", base("attacker").position, patrol(point(0.15, 0.5))), base("attacker").airbase),
    flight(a("a-strike", "Attacker strike aircraft", "generic-strike-flight", base("attacker").position), base("attacker").airbase),
    flight(
      a("a-helos", "Attacker assault helicopters", "generic-transport-helicopter-flight", base("attacker").position, {
        aboard: [{ id: "a-air-assault", name: "Attacker air assault infantry", template: "generic-air-assault-company" }],
      }),
      base("attacker").airbase,
    ),
    flight(a("a-gunships", "Attacker attack helicopters", "generic-attack-helicopter-flight", base("attacker").position), base("attacker").airbase),
    flight(d("d-fighters", "Defender fighters", "generic-fighter-flight", base("defender").position, patrol(point(0.8, 0.5))), base("defender").airbase),
    ...navalForces(grid, at(0, 0.5), at(1, 0.5), point(0.5, 0.5)),
  ];
}

type UnitArgs = [id: string, name: string, template: string, position: GeoPoint, more?: Pick<Partial<ScenarioUnit>, "orders" | "aboard">];

/** A unit of the demo forces: ready at H-hour, waiting for orders, with no one aboard, unless `more` says otherwise. */
function unit(side: SideId, ...[id, name, template, position, more]: UnitArgs): ScenarioUnit {
  return { id, side, name, template, position, airbase: null, available: AT_H_HOUR, orders: [], aboard: [], ...more };
}

/** A flight of the demo forces, based at the airbase. */
function flight(u: ScenarioUnit, airbase: string): ScenarioUnit {
  return { ...u, airbase };
}

/** The two sides' ships start at least this far apart, metres. */
const MIN_SEA_SEPARATION_M = 20_000;
/** How far along from the attacker's ships toward the defender's its amphibious group starts. */
const AMPHIBIOUS_AT = 0.05;
/** How far along from the defender's ships toward the attacker's the defender lays its minefield: near enough to be laid before the attacker comes in sight. */
const MINEFIELD_AT = 0.12;
/** The defender's coastal missile battery stands on the highest ground within this distance of its naval base, metres. */
const COASTAL_BATTERY_RADIUS_M = 5000;

/**
 * The demo's ships and naval bases, on the largest sea in the grid: each
 * side's base on the coast nearest its side's point, its ships on the open
 * water nearest the base; the attacker's landing force is sent to land its
 * troops by `objective`. None without a grid, without a large enough sea, or
 * when the two sides' ships would start too close together.
 */
function navalForces(grid: TheaterGrid | null, attackerSide: GeoPoint, defenderSide: GeoPoint, objective: GeoPoint): ScenarioUnit[] {
  const sea = grid ? largestSea(grid) : null;
  if (!grid || !sea) return [];
  const aBase = nearestCoast(grid, sea, attackerSide);
  const dBase = nearestCoast(grid, sea, defenderSide);
  if (!aBase || !dBase) return [];
  const a = nearestOpenWater(grid, sea, aBase);
  const d = nearestOpenWater(grid, sea, dBase);
  if (distanceM(a, d) < MIN_SEA_SEPARATION_M) return [];
  return [
    unit("attacker", "a-ships", "Attacker surface group", "generic-surface-group", a, { orders: [{ kind: "move", to: d }] }),
    unit("attacker", "a-fac", "Attacker fast attack craft", "generic-fac-squadron", nearestOpenWater(grid, sea, interpolateGreatCircle(a, d, 0.1)), {
      orders: [{ kind: "move", to: d }],
    }),
    // Alongside the base: a ship on a quay can put to sea.
    unit("attacker", "a-mcm", "Attacker mine countermeasures", "generic-mcm-group", aBase),
    unit("attacker", "a-naval-base", "Attacker naval base", "generic-naval-base", aBase),
    // Beside the frigates, a little toward the enemy.
    unit("attacker", "a-amphib", "Attacker amphibious group", "generic-amphibious-group", nearestOpenWater(grid, sea, interpolateGreatCircle(a, d, AMPHIBIOUS_AT)), {
      aboard: [
        { id: "a-marines", name: "Attacker marines", template: "generic-mech-infantry-company" },
        { id: "a-marine-tanks", name: "Attacker marine tanks", template: "generic-tank-platoon" },
      ],
      orders: [{ kind: "land", to: objective }],
    }),
    unit("defender", "d-frigate", "Defender frigate", "generic-frigate", d),
    unit("defender", "d-naval-base", "Defender naval base", "generic-naval-base", dBase),
    // Alongside the base, where it loaded its mines.
    unit("defender", "d-minelayer", "Defender minelayer", "generic-minelayer", dBase, {
      orders: [
        { kind: "layMines", to: nearestOpenWater(grid, sea, interpolateGreatCircle(d, a, MINEFIELD_AT)) },
        { kind: "move", to: d },
      ],
    }),
    unit("defender", "d-coastal", "Defender coastal missiles", "generic-coastal-missile-battery", highGround(grid, dBase, COASTAL_BATTERY_RADIUS_M) ?? dBase),
  ];
}

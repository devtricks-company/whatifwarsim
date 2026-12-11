import type { BBox, TheaterGrid } from "@whatifsim/geo";
import { distanceM, interpolateGreatCircle, SIDES, type GeoPoint, type SideId } from "@whatifsim/sim";
import { deriveTheater, MARGIN_KM } from "../editor/targetArea";
import { highGround, largestSea, nearestCoast, nearestLand, nearestOpenWater } from "./placement";
import { SCENARIO_FORMAT, type Scenario, type ScenarioUnit, type SideSetup } from "./types";
import { coverPoints, defaultZones } from "./zones";

/** Where the demo forces stand until a target area is drawn: central Crete. */
export const DEFAULT_DEMO_AREA: BBox = { west: 24.6, south: 35.05, east: 25.4, north: 35.35 };

export const DEMO_SEED = 1;

/** Sides with no country; the player gives the attacker's orders and the computer the defender's. */
export function demoSides(): Record<SideId, SideSetup> {
  return { attacker: { country: null, controller: "player" }, defender: { country: null, controller: "computer" } };
}

/** The demo preset as a whole scenario: its sides, forces and deploy zones in `area` (central Crete if null), on `grid`. */
export function demoScenario(grid: TheaterGrid | null, area: BBox | null = null): Scenario {
  const at = area ?? DEFAULT_DEMO_AREA;
  const { units, zones } = demoPlacement(at, deriveTheater(at, MARGIN_KM.default).theater, grid);
  return { format: SCENARIO_FORMAT, targetArea: area, marginKm: MARGIN_KM.default, sides: demoSides(), units, zones, seed: DEMO_SEED };
}

/**
 * The demo forces in `area` (in `theater`), on `grid`, and deploy zones that
 * hold them: the default zones, grown where one of the side's units (or its
 * airbase) stands outside.
 */
export function demoPlacement(area: BBox, theater: BBox, grid: TheaterGrid | null): { units: ScenarioUnit[]; zones: Record<SideId, BBox> } {
  const units = demoForces(area, grid);
  const zones = defaultZones(area, theater);
  for (const side of SIDES) zones[side] = coverPoints(zones[side], units.filter((u) => u.side === side).map((u) => u.position));
  return { units, zones };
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
 * airbase lies outside the area, beyond its own edge.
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
export function demoForces(area: BBox, grid: TheaterGrid | null): ScenarioUnit[] {
  const at = (fx: number, fy: number): GeoPoint => ({ lon: area.west + fx * (area.east - area.west), lat: area.south + fy * (area.north - area.south) });
  const point = (fx: number, fy: number) => nearestLand(grid, at(fx, fy));
  /** An airbase level with the middle of the area, `fx` of its width from the west edge (outside it below 0 or above 1). */
  const base = (fx: number) => at(fx, 0.5);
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
    a("a-fighters", "Attacker fighters", "generic-fighter-flight", base(-0.3), patrol(point(0.15, 0.5))),
    a("a-strike", "Attacker strike aircraft", "generic-strike-flight", base(-0.3)),
    a("a-helos", "Attacker assault helicopters", "generic-transport-helicopter-flight", base(-0.3), {
      aboard: [{ id: "a-air-assault", name: "Attacker air assault infantry", template: "generic-air-assault-company" }],
    }),
    a("a-gunships", "Attacker attack helicopters", "generic-attack-helicopter-flight", base(-0.3)),
    d("d-fighters", "Defender fighters", "generic-fighter-flight", base(1.3), patrol(point(0.8, 0.5))),
    ...navalForces(grid, at(0, 0.5), at(1, 0.5), point(0.5, 0.5)),
  ];
}

type UnitArgs = [id: string, name: string, template: string, position: GeoPoint, more?: Pick<Partial<ScenarioUnit>, "orders" | "aboard">];

/** A unit of the demo forces: waiting for orders, with no one aboard, unless `more` says otherwise. */
function unit(side: SideId, ...[id, name, template, position, more]: UnitArgs): ScenarioUnit {
  return { id, side, name, template, position, orders: [], aboard: [], ...more };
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

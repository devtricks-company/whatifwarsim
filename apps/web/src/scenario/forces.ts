import type { TheaterGrid } from "@whatifsim/geo";
import { craftLiftT, distanceM, heaviestPlatformT, liftCapacityT, unitWeightT, type GeoPoint, type OrderSpec, type SideId } from "@whatifsim/sim";
import { templateUnit, unitTemplate, type UnitProfile } from "../run/simRules";
import { SIDE_ROLE } from "./countries";
import { nearestLand, nearestWater } from "./placement";
import type { EmbarkedUnit, ScenarioUnit } from "./types";

/** How a unit stands on the map: a land unit, a fixed installation (a depot, a naval base), a ship, or a flight (at its base). */
export type UnitKind = "land" | "installation" | "ship" | "flight";

const PROFILES = new Map<string, UnitProfile>();

/** What a unit built from the template is like (cached: templates do not change). */
export function profileOf(template: string): UnitProfile {
  let p = PROFILES.get(template);
  if (!p) {
    p = templateUnit(template);
    PROFILES.set(template, p);
  }
  return p;
}

export function unitKind(template: string): UnitKind {
  const p = profileOf(template);
  return p.flight ? "flight" : p.mobility === "sea" ? "ship" : p.mobility === null ? "installation" : "land";
}

/** A landing ship group or a transport helicopter flight: it can start with land units aboard. */
export function isCarrierTemplate(template: string): boolean {
  const kind = unitKind(template);
  return (kind === "ship" || kind === "flight") && liftCapacityT(profileOf(template)) > 0;
}

/** The template's name without the "Generic " the placeholder records start with. */
export function templateLabel(template: string): string {
  const name = unitTemplate(template)?.name ?? template;
  return name.replace(/^Generic /, "");
}

/** A click is moved onto land (or water, for a ship) only this many grid cells; any further and it is refused. */
const SNAP_CELLS = 2.5;

export type Spot = { ok: true; position: GeoPoint } | { ok: false; reason: string };

/**
 * Where a unit of the template stands when placed at `p`: a flight's base is
 * wherever it is put; a land unit or installation goes on the land cell
 * nearest the point, a ship on the nearest water, as long as that is close
 * by. Ships need a baked theater: without one there is no water to put them on.
 */
export function spotFor(template: string, p: GeoPoint, grid: TheaterGrid | null): Spot {
  const kind = unitKind(template);
  if (kind === "flight") return { ok: true, position: p };
  if (kind === "ship" && !grid) return { ok: false, reason: "Ships need a baked theater, so they have water to sail on: bake the terrain first." };
  const spot = kind === "ship" ? nearestWater(grid, p) : nearestLand(grid, p);
  const far = !spot || (grid !== null && distanceM(spot, p) > SNAP_CELLS * grid.cellSizeM);
  if (far) return { ok: false, reason: kind === "ship" ? "Ships go on the water: click on the sea." : "Land units go on land: click on land." };
  return { ok: true, position: spot };
}

/** Why a unit of the template cannot start aboard the carrier, given who is already aboard; null if it can. */
export function boardingProblem(carrier: ScenarioUnit, template: string): string | null {
  if (unitKind(template) !== "land") return "Only land units can start aboard.";
  if (!isCarrierTemplate(carrier.template)) return `${carrier.name} carries no troops.`;
  const lift = profileOf(carrier.template);
  const unit = profileOf(template);
  const weight = unitWeightT(unit);
  if (weight === null) return "Its weight is not known, so it cannot go aboard.";
  const craft = craftLiftT(lift);
  const heaviest = heaviestPlatformT(unit);
  if (heaviest > craft) return `Its heaviest vehicle (${tonnes(heaviest)}) is more than one craft of ${carrier.name} can lift (${tonnes(craft)}).`;
  const used = carrier.aboard.reduce((t, a) => t + (unitWeightT(profileOf(a.template)) ?? 0), 0);
  const room = liftCapacityT(lift) - used;
  if (weight > room) return `It weighs ${tonnes(weight)}, and ${carrier.name} has room for ${tonnes(Math.max(0, room))} more.`;
  return null;
}

function tonnes(t: number): string {
  return `${Math.round(t * 10) / 10} t`;
}

/** Every unit, top-level and aboard, with the carrier of those aboard. */
export function allUnits(units: readonly ScenarioUnit[]): { unit: ScenarioUnit | EmbarkedUnit; side: SideId; carrier: ScenarioUnit | null }[] {
  return units.flatMap((u) => [{ unit: u, side: u.side, carrier: null }, ...u.aboard.map((a) => ({ unit: a, side: u.side, carrier: u }))]);
}

/** A unit anywhere in the forces: where it is, its side and, if it is aboard, its carrier. */
export function findUnit(units: readonly ScenarioUnit[], id: string): ReturnType<typeof allUnits>[number] | undefined {
  return allUnits(units).find((x) => x.unit.id === id);
}

/** The first free id for a new unit of the side: a-1, a-2… for the attacker, d-1… for the defender. */
export function nextUnitId(units: readonly ScenarioUnit[], side: SideId): string {
  const taken = new Set(allUnits(units).map((x) => x.unit.id));
  const prefix = side === "attacker" ? "a" : "d";
  let n = 1;
  while (taken.has(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}

/** A name for a new unit that no unit has yet: "Attacker armoured company 2". */
export function newUnitName(units: readonly ScenarioUnit[], side: SideId, template: string): string {
  const label = templateLabel(template);
  const base = `${SIDE_ROLE[side]} ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
  const taken = new Set(allUnits(units).map((x) => x.unit.name));
  let n = 1;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** The forces with a new unit at `position`, waiting for orders. */
export function withNewUnit(units: readonly ScenarioUnit[], side: SideId, template: string, position: GeoPoint): ScenarioUnit[] {
  const unit: ScenarioUnit = { id: nextUnitId(units, side), side, name: newUnitName(units, side, template), template, position, orders: [], aboard: [] };
  return [...units, unit];
}

/** The forces with a new land unit aboard the carrier (last to land). */
export function withNewUnitAboard(units: readonly ScenarioUnit[], carrierId: string, template: string): ScenarioUnit[] {
  const carrier = units.find((u) => u.id === carrierId);
  if (!carrier) return [...units];
  const unit: EmbarkedUnit = { id: nextUnitId(units, carrier.side), name: newUnitName(units, carrier.side, template), template };
  return units.map((u) => (u === carrier ? { ...u, aboard: [...u.aboard, unit] } : u));
}

/**
 * The forces with a unit moved to `position`. A unit aboard comes ashore there
 * (waiting for orders); a unit on the map keeps its orders.
 */
export function withUnitMoved(units: readonly ScenarioUnit[], id: string, position: GeoPoint): ScenarioUnit[] {
  const found = findUnit(units, id);
  if (!found) return [...units];
  if (!found.carrier) return units.map((u) => (u.id === id ? { ...u, position } : u));
  const { unit, side, carrier } = found;
  const ashore: ScenarioUnit = { id: unit.id, side, name: unit.name, template: unit.template, position, orders: [], aboard: [] };
  return [...units.map((u) => (u === carrier ? { ...u, aboard: u.aboard.filter((a) => a.id !== id) } : u)), ashore];
}

/**
 * The forces with a land unit put aboard the carrier (last to land), from the
 * map or from another carrier. It gives up its orders, and orders that named
 * it (a pickup, an attack) are dropped.
 */
export function withUnitAboard(units: readonly ScenarioUnit[], id: string, carrierId: string): ScenarioUnit[] {
  const found = findUnit(units, id);
  if (!found || id === carrierId) return [...units];
  const unit: EmbarkedUnit = { id: found.unit.id, name: found.unit.name, template: found.unit.template };
  const without = units.filter((u) => u.id !== id).map((u) => (u === found.carrier ? { ...u, aboard: u.aboard.filter((a) => a.id !== id) } : u));
  return dropOrdersNaming(
    without.map((u) => (u.id === carrierId ? { ...u, aboard: [...u.aboard, unit] } : u)),
    new Set([id]),
  );
}

/** The forces without the unit (and, for a carrier, without the units aboard it); orders that named any of them are dropped. */
export function withUnitRemoved(units: readonly ScenarioUnit[], id: string): ScenarioUnit[] {
  const found = findUnit(units, id);
  if (!found) return [...units];
  const gone = new Set([id, ...(found.carrier ? [] : (found.unit as ScenarioUnit).aboard.map((a) => a.id))]);
  const kept = units.filter((u) => u.id !== id).map((u) => (u === found.carrier ? { ...u, aboard: u.aboard.filter((a) => a.id !== id) } : u));
  return dropOrdersNaming(kept, gone);
}

/** Orders that name another unit: the unit attacked, the ship boarded, the troops picked up. */
function namedUnit(o: OrderSpec): string | null {
  return o.kind === "attack" ? o.target : o.kind === "embark" ? o.ship : o.kind === "pickup" ? o.troops : null;
}

function dropOrdersNaming(units: ScenarioUnit[], ids: ReadonlySet<string>): ScenarioUnit[] {
  return units.map((u) => {
    const orders = u.orders.filter((o) => {
      const named = namedUnit(o);
      return named === null || !ids.has(named);
    });
    return orders.length === u.orders.length ? u : { ...u, orders };
  });
}

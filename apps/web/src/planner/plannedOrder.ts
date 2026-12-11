import { cellIndexAt, TerrainClass, type BBox, type TheaterGrid } from "@whatifsim/geo";
import { liftCapacityT, type GeoPoint, type OrderSpec } from "@whatifsim/sim";
import { SIM_RULES } from "../run/simRules";
import { findUnit, profileOf, unitKind } from "../scenario/forces";
import type { Scenario, ScenarioUnit } from "../scenario/types";
import { OPENING } from "../state/plannerStore";

/** A right-click on the globe in the Planner, with the unit it is for. */
export interface PlanClick {
  /** `OPENING` or a phase's id. */
  phase: string;
  unit: string;
  /** Units drawn where the click landed, if any. */
  clicked: readonly string[];
  /** The point on the ground clicked, if the click hit the globe. */
  point: GeoPoint | null;
  /** Add the order after the unit's orders there, instead of replacing them. */
  append: boolean;
  /** Lay mines there (Alt + right-click). */
  layMines: boolean;
}

export type PlannedOrder = { ok: true; orders: OrderSpec[]; notice?: string } | { ok: false; notice: string };

/**
 * The orders a right-click plans for a unit, as the Run's order tool would
 * give them, or why it plans none:
 * - on an enemy unit: there is no planned attack (the enemy has to be spotted
 *   first; units fight what they meet), so it sends the unit where the enemy
 *   stands at H-hour (a flight patrols over it);
 * - a land unit on one of its side's landing ships: embark on it;
 * - transport helicopters on a land unit of their side: pick it up;
 * - a point: a flight patrols over it, or sets its troops down there when it
 *   has some aboard (or picks some up before) and the point is on land; a ship
 *   with troops aboard lands them on a point ashore; Alt lays mines there (a
 *   ship with mines aboard); anything else moves there. Points must be inside
 *   the theater, except for flights; land units go on land when the terrain
 *   is baked.
 * The engine checks the rest when the order is given in the run (room
 * aboard, routes), and logs why if it refuses it.
 */
export function plannedOrder(
  scenario: Pick<Scenario, "units" | "phases">,
  click: PlanClick,
  theater: BBox,
  grid: TheaterGrid | null,
): PlannedOrder {
  const found = findUnit(scenario.units, click.unit);
  if (!found) return { ok: false, notice: "Select a unit first: left-click it on the globe, or pick it in the list." };
  const unit = found.unit;
  const kind = unitKind(unit.template);
  if (kind === "installation") return { ok: false, notice: `${unit.name} is a fixed installation: it takes no orders.` };
  if (found.carrier && click.phase === OPENING) {
    return { ok: false, notice: `${unit.name} starts aboard ${found.carrier.name}: give it orders in a phase that starts after it has landed.` };
  }
  const current = click.phase === OPENING ? (unit as ScenarioUnit).orders : (scenario.phases.find((p) => p.id === click.phase)?.tasks.find((t) => t.unit === unit.id)?.orders ?? []);
  const withOrder = (o: OrderSpec, notice?: string): PlannedOrder => ({ ok: true, orders: click.append ? [...current, o] : [o], ...(notice ? { notice } : {}) });

  const lift = liftCapacityT(profileOf(unit.template)) > 0;
  const aboard = found.carrier ? [] : (unit as ScenarioUnit).aboard;
  const other = click.layMines ? undefined : click.clicked.map((id) => findUnit(scenario.units, id)).find((x) => x && x.unit.id !== unit.id && !x.carrier);
  if (other) {
    const target = other.unit as ScenarioUnit;
    const targetKind = unitKind(target.template);
    if (other.side !== found.side) {
      const note = `Attacks cannot be planned: the enemy has to be spotted first, and units fight what they meet. ${unit.name} is sent to where ${target.name} stands at H-hour.`;
      if (kind === "flight") return withOrder({ kind: "patrol", to: target.position }, note);
      if (!inside(theater, target.position)) return { ok: false, notice: "That point is outside the theater. Units can only be sent inside it." };
      return withOrder({ kind: "move", to: target.position }, note);
    }
    if (kind === "land" && liftCapacityT(profileOf(target.template)) > 0) {
      if (targetKind === "flight") return { ok: false, notice: `Helicopters come for their troops: select ${target.name} and right-click ${unit.name} to have it picked up.` };
      return withOrder({ kind: "embark", ship: target.id });
    }
    if (kind === "flight" && lift && targetKind === "land") return withOrder({ kind: "pickup", troops: target.id });
  }

  const to = click.point ?? (other ? (other.unit as ScenarioUnit).position : null);
  if (!to) return { ok: false, notice: "Click on the ground." };
  if (kind === "flight") {
    if (lift && troopsAboard(scenario, unit.id, click.phase, click.append) && inside(theater, to) && onLand(grid, to)) return withOrder({ kind: "land", to });
    return withOrder({ kind: "patrol", to });
  }
  if (!inside(theater, to)) return { ok: false, notice: "That point is outside the theater. Units can only be sent inside it." };
  if (click.layMines) {
    if (kind !== "ship" || !carriesMines(unit.template)) return { ok: false, notice: "Alt + right-click lays mines: only for a ship with mines aboard." };
    return withOrder({ kind: "layMines", to });
  }
  if (kind === "ship") return withOrder({ kind: aboard.length > 0 && grid !== null && onLand(grid, to) ? "land" : "move", to });
  if (grid && !onLand(grid, to)) return { ok: false, notice: "Land units go on land: click on land (or on a landing ship of the side to embark)." };
  return withOrder({ kind: "move", to });
}

/**
 * Whether a carrier's plan has troops aboard it where a new order would go:
 * those it starts with, then picked up and set down by its orders before
 * (its opening orders, the phases listed before this one, and this phase's
 * orders when the new order comes after them).
 */
export function troopsAboard(scenario: Pick<Scenario, "units" | "phases">, unitId: string, phase: string, append: boolean): boolean {
  const unit = scenario.units.find((u) => u.id === unitId);
  if (!unit) return false;
  let troops = unit.aboard.length > 0;
  const follow = (orders: readonly OrderSpec[]) => {
    for (const o of orders) {
      if (o.kind === "pickup") troops = true;
      if (o.kind === "land") troops = false;
    }
  };
  if (phase === OPENING) {
    if (append) follow(unit.orders);
    return troops;
  }
  follow(unit.orders);
  for (const p of scenario.phases) {
    const orders = p.tasks.find((t) => t.unit === unitId)?.orders ?? [];
    if (p.id === phase) {
      if (append) follow(orders);
      break;
    }
    follow(orders);
  }
  return troops;
}

/** Whether units of the template set out with mines aboard. */
function carriesMines(template: string): boolean {
  return profileOf(template).elements.some((e) => e.count > 0 && e.weapons.some((w) => SIM_RULES.weapons[w.weapon]?.mine && (w.load ?? 0) > 0));
}

/** On a land cell of the baked grid; anywhere without one. */
function onLand(grid: TheaterGrid | null, p: GeoPoint): boolean {
  if (!grid) return true;
  const i = cellIndexAt(grid, p);
  return i >= 0 && grid.terrain[i] !== TerrainClass.Water;
}

function inside(b: BBox, p: GeoPoint): boolean {
  return p.lon >= b.west && p.lon <= b.east && p.lat >= b.south && p.lat <= b.north;
}

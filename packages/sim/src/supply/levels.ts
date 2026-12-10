import type { ElementState, SupplyModel, UnitState, WeaponMount, WorldState } from "../core/types";
import { emit } from "../core/world";

/** Never moves: no mobility class and not a flight (e.g. a supply depot). */
export function isFixed(unit: Pick<UnitState, "mobility" | "flight">): boolean {
  return unit.mobility === null && unit.flight === null;
}

/** Shots a mount holds when full, for the platforms the element has left (0 for a weapon without a load). */
export function fullRounds(element: Pick<ElementState, "count">, mount: Pick<WeaponMount, "load" | "count">): number {
  return (mount.load ?? 0) * mount.count * element.count;
}

/** Supplies the unit can carry for others when full, tonnes (for the platforms it has left). */
export function cargoCapacityT(unit: Pick<UnitState, "elements">): number {
  let t = 0;
  for (const e of unit.elements) t += e.count * (e.cargoT ?? 0);
  return t;
}

/** Fuel the unit's vehicles hold when full, tonnes (for the platforms it has left). */
export function fuelCapacityT(unit: Pick<UnitState, "elements">): number {
  let t = 0;
  for (const e of unit.elements) t += e.count * (e.fuelT ?? 0);
  return t;
}

/** After losses: the platforms left carry at most a full load of cargo (the stock of those lost is lost with them). */
export function capCargo(unit: Pick<UnitState, "elements" | "cargo">): void {
  if (unit.cargo !== null) unit.cargo = Math.min(unit.cargo, cargoCapacityT(unit));
}

/**
 * How full each counted weapon is, by weapon id: shots left ÷ shots when full,
 * over all the unit's platforms. Weapons without a load are left out.
 */
export function ammoLevels(unit: Pick<UnitState, "elements">): Map<string, number> {
  const left = new Map<string, number>();
  const full = new Map<string, number>();
  for (const e of unit.elements) {
    for (const m of e.weapons) {
      if (m.load === undefined) continue;
      left.set(m.weapon, (left.get(m.weapon) ?? 0) + (m.rounds ?? 0));
      full.set(m.weapon, (full.get(m.weapon) ?? 0) + fullRounds(e, m));
    }
  }
  const levels = new Map<string, number>();
  for (const [w, f] of full) if (f > 0) levels.set(w, Math.min(1, left.get(w)! / f));
  return levels;
}

/** Below full tanks or a full load of any counted weapon. */
export function isShort(unit: Pick<UnitState, "fuel" | "elements">): boolean {
  if (unit.fuel !== null && unit.fuel < 1) return true;
  for (const e of unit.elements) for (const m of e.weapons) if (m.load !== undefined && (m.rounds ?? 0) < fullRounds(e, m)) return true;
  return false;
}

/** Its lowest supply level: the emptiest of its fuel and its counted weapons, 0–1 (1 when it counts none). */
export function lowestLevel(unit: Pick<UnitState, "fuel" | "elements">): number {
  let level = unit.fuel ?? 1;
  for (const l of ammoLevels(unit).values()) level = Math.min(level, l);
  return level;
}

/** Busy fighting, so it cannot take on supplies: firing, or held down by fire. */
export function inCombat(unit: Pick<UnitState, "firing" | "suppression">, model: Pick<SupplyModel, "maxSuppression">): boolean {
  return unit.firing.length > 0 || unit.suppression > model.maxSuppression;
}

/**
 * Bring a land unit's `shortages` up to date with its fuel and ammunition,
 * reporting each new one: `fuelLow` / `fuelOut`, and `ammoLow` / `ammoOut`
 * with the `weapon`. A level reported low is reported again only when it runs
 * out, and either only once it has been back above the low mark in between.
 */
export function reportShortages(world: WorldState, unit: UnitState, model: Pick<SupplyModel, "lowLevel">): void {
  if (unit.flight) return;
  const check = (key: string, level: number, low: string, out: string, payload: Record<string, string>) => {
    const was = unit.shortages[key];
    if (level >= model.lowLevel) {
      if (was) delete unit.shortages[key];
      return;
    }
    const now = level <= 0 ? "out" : "low";
    if (was === "out" || was === now) return;
    unit.shortages[key] = now;
    emit(world, now === "out" ? out : low, payload);
  };
  if (unit.fuel !== null) check("fuel", unit.fuel, "fuelLow", "fuelOut", { unit: unit.id });
  for (const [weapon, level] of ammoLevels(unit)) check(`ammo:${weapon}`, level, "ammoLow", "ammoOut", { unit: unit.id, weapon });
}

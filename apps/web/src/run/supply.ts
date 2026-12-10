import type { UnitView } from "../workers/protocol";

type SupplyFacts = Pick<UnitView, "mobility" | "flight" | "fuel" | "fuelRangeKm" | "stores" | "cargo">;

/** A fixed installation (a supply depot): never moves and takes no orders. */
export function isFixed(unit: Pick<UnitView, "mobility" | "flight">): boolean {
  return unit.mobility === null && unit.flight === null;
}

/** "64%, about 290 km" for a vehicle unit; null when it burns no fuel moving (on foot, installations, flights). */
export function formatFuel(unit: Pick<UnitView, "fuel" | "fuelRangeKm">): string | null {
  if (unit.fuel === null || unit.fuelRangeKm === null) return null;
  if (unit.fuel <= 0) return "Empty";
  const km = unit.fuel * unit.fuelRangeKm;
  return `${Math.round(unit.fuel * 100)}%, about ${km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString("en-US")} km`;
}

/** "80 of 100 t" for a supply unit or depot; null for units that carry no supplies. */
export function formatCargo(unit: Pick<UnitView, "cargo">): string | null {
  if (!unit.cargo) return null;
  const t = (x: number) => (x > 0 && x < 10 ? x.toFixed(1) : Math.round(x).toLocaleString("en-US"));
  return `${t(unit.cargo.tonnes)} of ${t(unit.cargo.capacity)} t`;
}

/** Share of a full load left of a weapon's ammunition; 1 when nothing is left to carry it. */
export function storeLevel(store: UnitView["stores"][number]): number {
  return store.full > 0 ? store.rounds / store.full : 1;
}

/** What it is short of, worst first: out of fuel, out of ammunition, low on either (below `lowLevel` of a full load). */
export function shortage(unit: SupplyFacts, lowLevel: number): "out of fuel" | "out of ammo" | "low fuel" | "low ammo" | null {
  if (unit.flight) return null;
  const ammo = unit.stores.filter((s) => s.full > 0).map(storeLevel);
  if (unit.fuel !== null && unit.fuel <= 0) return "out of fuel";
  if (ammo.some((l) => l <= 0)) return "out of ammo";
  if (unit.fuel !== null && unit.fuel < lowLevel) return "low fuel";
  if (ammo.some((l) => l < lowLevel)) return "low ammo";
  return null;
}

/** Added to a land unit's label on the globe when it is short of supplies, e.g. " (low ammo)". */
export function supplyLabelSuffix(unit: SupplyFacts, lowLevel: number): string {
  const s = shortage(unit, lowLevel);
  return s ? ` (${s})` : "";
}

/** Who it is drawing supplies from, for the unit panel; null when it is not being resupplied. */
export function resupplyText(unit: Pick<UnitView, "id" | "resupplying">, nameOf: (id: string) => string): string | null {
  if (!unit.resupplying) return null;
  return unit.resupplying === unit.id ? "Topping up from its own cargo" : `Drawing supplies from ${nameOf(unit.resupplying)}`;
}

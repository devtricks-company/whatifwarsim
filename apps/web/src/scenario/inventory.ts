import { CountryInventory } from "@whatifsim/data";
import type { SideId } from "@whatifsim/sim";
import { inventoryRecords } from "../run/bundledData";
import { platformProfile, unitTemplate } from "../run/simRules";
import type { ScenarioUnit } from "./types";

/** Country inventories bundled with the app (packages/data/countries): two made-up sample countries, then real ones from public sources. */
export const INVENTORIES: readonly CountryInventory[] = CountryInventory.array().parse(inventoryRecords);

const BY_COUNTRY = new Map(INVENTORIES.map((i) => [i.country, i]));

/** The country's inventory, or undefined if there is no data for it (or no country). */
export function inventoryOf(country: string | null): CountryInventory | undefined {
  return country ? BY_COUNTRY.get(country) : undefined;
}

/**
 * Platforms a side's country owns, by platform id: Infinity for support it fields in any number (the inventory's
 * `unlimited`); null when the side is not limited (no country, or no inventory data for it).
 */
export function ownedPlatforms(country: string | null): Map<string, number> | null {
  const inventory = inventoryOf(country);
  if (!inventory) return null;
  const owned = new Map(inventory.entries.map((e) => [e.platformId, e.count.value]));
  for (const id of inventory.unlimited) owned.set(id, Number.POSITIVE_INFINITY);
  return owned;
}

/** Whether a side's country can field a unit of the template at all, used or not: it owns every platform the unit is made of. */
export function canField(template: string, owned: ReadonlyMap<string, number> | null): boolean {
  return owned === null || composition(template).every((c) => (owned.get(c.platformId) ?? 0) >= c.count);
}

/** The platforms a template's unit is made of. */
export function composition(template: string): readonly { platformId: string; count: number }[] {
  const t = unitTemplate(template);
  if (!t) throw new Error(`The data has no unit template "${template}".`);
  return t.composition;
}

/** Platforms a side's forces use, by platform id, units aboard included. */
export function platformsInUse(units: readonly ScenarioUnit[], side: SideId): Map<string, number> {
  const used = new Map<string, number>();
  const add = (template: string) => {
    for (const c of composition(template)) used.set(c.platformId, (used.get(c.platformId) ?? 0) + c.count);
  };
  for (const u of units) {
    if (u.side !== side) continue;
    add(u.template);
    for (const a of u.aboard) add(a.template);
  }
  return used;
}

/** How many more units of a template a side can field with what is left; Infinity when it is not limited. */
export function moreAvailable(template: string, owned: ReadonlyMap<string, number> | null, used: ReadonlyMap<string, number>): number {
  if (!owned) return Number.POSITIVE_INFINITY;
  let n = Number.POSITIVE_INFINITY;
  for (const c of composition(template)) n = Math.min(n, Math.floor(Math.max(0, (owned.get(c.platformId) ?? 0) - (used.get(c.platformId) ?? 0)) / c.count));
  return n;
}

/** One line of a side's inventory: what it owns of a platform (Infinity: not counted), and what its forces use. */
export interface InventoryLine {
  platformId: string;
  name: string;
  owned: number;
  used: number;
}

/**
 * The side's inventory against its forces: every platform it owns or uses,
 * in the inventory's order, then platforms it uses but does not own.
 */
export function inventoryLines(owned: ReadonlyMap<string, number>, used: ReadonlyMap<string, number>): InventoryLine[] {
  const ids = [...owned.keys(), ...[...used.keys()].filter((id) => !owned.has(id))];
  return ids.map((platformId) => ({ platformId, name: platformProfile(platformId).name, owned: owned.get(platformId) ?? 0, used: used.get(platformId) ?? 0 }));
}

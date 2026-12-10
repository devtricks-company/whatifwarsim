import { distanceM } from "../core/geo";
import type { SimContext, System, UnitState, WorldState } from "../core/types";
import { emit } from "../core/world";
import { cargoCapacityT, fuelCapacityT, fullRounds, inCombat, isFixed, reportShortages } from "../supply/levels";
import { isMoving } from "./combat";

/**
 * Resupply of land units, every `intervalSeconds`.
 *
 * Supply sources are a side's units that carry cargo (supply units and depots)
 * with some left, that are not broken and not on the move. A land unit at a
 * halt and out of combat (not firing, suppression at most `maxSuppression`)
 * draws ammunition and fuel from the nearest source within `rangeM` (a supply
 * unit draws on its own cargo first). Each handover fills up to
 * `refillPerHour` × the interval of each weapon's full load and of the fuel
 * tanks, paid for by weight out of the source's stock: fuel first, then each
 * weapon in turn while the stock lasts. A supply unit at a halt near a depot
 * also reloads its cargo, at the same rate. Flights rearm at their base instead.
 *
 * A unit's `resupplying` names the source it is drawing on; a fight pauses that
 * without clearing it, so a unit fighting on and off is reported once.
 *
 * Events: `resupplyStarted` (a unit starts drawing on another unit), `resupplied`
 * (it is full again), `supplyExhausted` (a source has handed out its last tonne).
 */
export const supply: System = (world, ctx) => {
  const model = ctx.supply;
  const every = Math.max(1, Math.round(model.intervalSeconds / world.tickSeconds));
  if (world.tick % every !== 0) return;
  const share = (model.refillPerHour * every * world.tickSeconds) / 3600;

  for (const unit of world.units) {
    // Fighting pauses a unit's resupply without ending it.
    if (unit.flight || inCombat(unit, model)) continue;
    const was = unit.resupplying;
    unit.resupplying = null;
    if (isMoving(unit) || !needsAnything(unit)) continue;

    let by: UnitState | null = null;
    if (needsOwn(unit)) {
      const source = nearestSource(world, ctx, unit, false);
      if (source && handOver(world, ctx, unit, source, share)) by = source;
    }
    if (needsCargo(unit)) {
      const depot = nearestSource(world, ctx, unit, true);
      if (depot && reload(world, unit, depot, share)) by = depot;
    }
    if (!by) continue;
    unit.resupplying = by.id;
    reportShortages(world, unit, model);
    // Drawing on its own cargo is not news.
    if (by === unit) continue;
    if (!needsAnything(unit)) emit(world, "resupplied", { unit: unit.id, by: by.id });
    else if (was !== by.id) emit(world, "resupplyStarted", { unit: unit.id, by: by.id });
  }
};

/** Short of fuel or of any counted ammunition. */
function needsOwn(unit: UnitState): boolean {
  if (unit.fuel !== null && unit.fuel < 1) return true;
  for (const e of unit.elements) for (const m of e.weapons) if (m.load !== undefined && (m.rounds ?? 0) < fullRounds(e, m)) return true;
  return false;
}

/** A supply unit (not a depot) with room for more cargo. */
function needsCargo(unit: UnitState): boolean {
  return unit.cargo !== null && !isFixed(unit) && unit.cargo < cargoCapacityT(unit);
}

function needsAnything(unit: UnitState): boolean {
  return needsOwn(unit) || needsCargo(unit);
}

/**
 * The nearest friendly source within reach with stock left: any supply unit
 * or depot (the unit itself counts, at distance 0), or for reloading cargo a
 * depot other than the unit. Ties go to the unit listed first.
 */
function nearestSource(world: WorldState, ctx: SimContext, unit: UnitState, depotsOnly: boolean): UnitState | null {
  let best: UnitState | null = null;
  let bestM = Infinity;
  for (const s of world.units) {
    if (s.side !== unit.side || s.flight || s.cargo === null || !(s.cargo > 0) || s.broken || isMoving(s)) continue;
    if (depotsOnly && (s === unit || !isFixed(s))) continue;
    const d = s === unit ? 0 : distanceM(unit.position, s.position);
    if (d <= ctx.supply.rangeM && d < bestM) {
      best = s;
      bestM = d;
    }
  }
  return best;
}

/** Fuel, then ammunition, up to `share` of a full load each, out of the source's stock. Returns whether anything was handed over. */
function handOver(world: WorldState, ctx: SimContext, unit: UnitState, source: UnitState, share: number): boolean {
  let stockKg = source.cargo! * 1000;
  let given = false;
  if (unit.fuel !== null && unit.fuel < 1) {
    const tankKg = fuelCapacityT(unit) * 1000;
    const add = Math.min(1 - unit.fuel, share, tankKg > 0 ? stockKg / tankKg : Infinity);
    if (add > 0) {
      unit.fuel = 1 - unit.fuel - add < 1e-9 ? 1 : unit.fuel + add;
      stockKg -= add * tankKg;
      given = true;
    }
  }
  for (const e of unit.elements) {
    for (const m of e.weapons) {
      if (m.load === undefined) continue;
      const full = fullRounds(e, m);
      const missing = full - (m.rounds ?? 0);
      if (missing <= 0) continue;
      const kg = ctx.weapons[m.weapon]?.roundKg ?? 0;
      const add = Math.min(missing, Math.max(1, Math.round(share * full)), kg > 0 ? Math.floor(stockKg / kg) : Infinity);
      if (add <= 0) continue;
      m.rounds = (m.rounds ?? 0) + add;
      stockKg -= add * kg;
      given = true;
    }
  }
  if (given) spend(world, source, source.cargo! - Math.max(0, stockKg) / 1000);
  return given;
}

/** A supply unit's cargo from a depot, up to `share` of a full load. Returns whether anything was loaded. */
function reload(world: WorldState, unit: UnitState, depot: UnitState, share: number): boolean {
  const capacity = cargoCapacityT(unit);
  const add = Math.min(capacity - unit.cargo!, share * capacity, depot.cargo!);
  if (!(add > 0)) return false;
  unit.cargo = capacity - unit.cargo! - add < 1e-9 ? capacity : unit.cargo! + add;
  spend(world, depot, add);
  return true;
}

/** Take `tonnes` out of a source's stock; `supplyExhausted` when that empties it. */
function spend(world: WorldState, source: UnitState, tonnes: number): void {
  const left = source.cargo! - tonnes;
  source.cargo = left < 1e-9 ? 0 : left;
  if (source.cargo === 0) emit(world, "supplyExhausted", { unit: source.id });
}

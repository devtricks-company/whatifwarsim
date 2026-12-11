import { inPlay, roundsLeft } from "../air/status";
import { applyLosses, removeUnits } from "../combat/losses";
import { distanceM } from "../core/geo";
import { chance } from "../core/rng";
import type { LayMinesOrder, MinefieldState, SimContext, System, UnitState, WorldState } from "../core/types";
import { emit } from "../core/world";
import { inMinefield, isSweeper, minefieldsToAvoid, mineMounts, routeCrosses, sweepRatePerHour } from "../naval/mines";
import { isShip } from "../naval/status";
import { reportShortages } from "../supply/levels";
import { planRoute } from "../terrain/route";
import { isMoving } from "./combat";

/**
 * Naval mines, after `movement`:
 *
 * - **Laying.** A ship at the end of a lay-mines order's route lays mines of
 *   its first mine weapon with any left, at the weapon's `ratePerMin` per
 *   mount, into a new minefield of the naval model's `minefieldRadiusM`
 *   centred where it lays the first one. The order ends when that weapon's
 *   mines are all laid.
 * - **Finding fields.** The other side learns of a field when one of its
 *   units with a sensor that detects mines (a mine-hunting sonar) comes
 *   within that sensor's range of the field's edge, when a mine
 *   countermeasures vessel enters it, or when one of its ships sets a mine
 *   off. Its ships whose routes cross the field then change course round it
 *   (as their later routes will: see `minefieldsToAvoid`).
 * - **Strikes.** Each ship of the other side under way inside a field, for
 *   each of its platforms, sets a mine off with chance
 *   1 − exp(−density × dangerWidthM × distance sailed in the tick), where
 *   density is the mines left over the field's area. Each mine set off is
 *   spent, and sinks the ship with the weapon's pk against it. The laying
 *   side's own ships know the safe lanes and never set its mines off; mine
 *   countermeasures vessels never do either, nor do ships at a halt.
 * - **Sweeping.** Mine countermeasures vessels of the other side inside a
 *   field it knows of clear `sweepPerHour` mines each per hour between them.
 * - A field with no mines left is gone.
 *
 * Events: `orderCompleted` with `outcome` "laid" (an order's mines are all
 * laid: the `field` and how many it got, `count`), `minefieldFound` (the other side learned of a field: `by` the unit
 * and `how`: "sensor", "sweeper" or "strike"), `rerouted` (a ship's route
 * changed to keep out of a field just found), `mineStrike` (mines a ship set
 * off, and the platforms lost), `minesSwept` (mines cleared, and how many
 * are left) and `minefieldCleared` (the field is gone; with whether the
 * other side knew of it).
 */
export const mines: System = (world, ctx) => {
  lay(world, ctx);
  for (const field of world.minefields) if (!field.discovered) findBySensors(world, ctx, field);
  const destroyed = new Set<string>();
  for (const field of world.minefields) strike(world, ctx, field, destroyed);
  removeUnits(world, destroyed);
  for (const field of world.minefields) sweep(world, field);
  for (const field of world.minefields) {
    if (field.mines <= 0) emit(world, "minefieldCleared", { field: field.id, side: field.side, discovered: field.discovered });
  }
  world.minefields = world.minefields.filter((f) => f.mines > 0);
};

function lay(world: WorldState, ctx: SimContext): void {
  for (const unit of world.units) {
    const order = unit.orders[0];
    if (order?.kind !== "layMines" || order.next === 0 || order.next < order.path.length) continue;
    const mounts = mineMounts(ctx, unit).filter((m) => m.mount.rounds !== undefined && m.mount.rounds > 0);
    const weapon = mounts[0]?.mount.weapon;
    if (weapon) {
      const using = mounts.filter((m) => m.mount.weapon === weapon);
      let ratePerMin = 0;
      for (const m of using) ratePerMin += ctx.weapons[weapon]!.ratePerMin * m.mount.count * m.element.count;
      const due = order.carry + (ratePerMin * world.tickSeconds) / 60;
      let n = Math.floor(due);
      order.carry = due - n;
      for (const m of using) {
        if (n <= 0) break;
        const k = Math.min(n, m.mount.rounds!);
        m.mount.rounds! -= k;
        n -= k;
        const field = fieldFor(world, ctx, unit, order, weapon);
        field.mines += k;
        field.laid += k;
      }
      if (using.some((m) => roundsLeft(m.mount) > 0)) continue;
    }
    unit.orders.shift();
    const field = world.minefields.find((f) => f.id === order.field);
    emit(world, "orderCompleted", {
      unit: unit.id,
      order: order.id,
      remaining: unit.orders.length,
      blocked: order.blocked,
      outcome: "laid",
      field: field?.id ?? null,
      count: field?.laid ?? 0,
    });
    reportShortages(world, unit, ctx.supply);
  }
}

/** The field the order is laying, started where the unit is if it has none yet (or it was cleared meanwhile). */
function fieldFor(world: WorldState, ctx: SimContext, unit: UnitState, order: LayMinesOrder, weapon: string): MinefieldState {
  const existing = world.minefields.find((f) => f.id === order.field);
  if (existing) return existing;
  const field: MinefieldState = {
    id: `f${world.nextMinefieldId++}`,
    side: unit.side,
    weapon,
    position: { lon: unit.position.lon, lat: unit.position.lat },
    radiusM: ctx.naval.minefieldRadiusM,
    mines: 0,
    laid: 0,
    discovered: false,
    swept: 0,
  };
  world.minefields.push(field);
  order.field = field.id;
  return field;
}

function findBySensors(world: WorldState, ctx: SimContext, field: MinefieldState): void {
  for (const unit of world.units) {
    if (unit.side === field.side || !inPlay(unit)) continue;
    const fromEdgeM = distanceM(unit.position, field.position) - field.radiusM;
    if (unit.sensors.some((s) => s.detects.includes("mine") && fromEdgeM <= s.rangeM)) return found(world, ctx, field, unit, "sensor");
    if (isShip(unit) && isSweeper(unit) && fromEdgeM <= 0) return found(world, ctx, field, unit, "sweeper");
  }
}

/** The other side learns of the field: its ships under way whose routes cross it change course. */
function found(world: WorldState, ctx: SimContext, field: MinefieldState, by: UnitState, how: "sensor" | "sweeper" | "strike"): void {
  field.discovered = true;
  emit(world, "minefieldFound", { field: field.id, side: by.side, by: by.id, how });
  for (const unit of world.units) {
    if (unit.side !== by.side || !isShip(unit) || isSweeper(unit)) continue;
    const order = unit.orders[0];
    if (!order || order.kind === "patrol" || (order.kind === "attack" && order.engaged)) continue;
    if (order.next === 0 || order.next >= order.path.length || !routeCrosses(unit, order, field)) continue;
    const avoid = minefieldsToAvoid(world, unit);
    const plan = planRoute(ctx, unit, unit.position, order.to, avoid);
    order.path = plan.path;
    order.blocked = plan.blocked;
    order.next = 1;
    emit(world, "rerouted", { unit: unit.id, order: order.id, field: field.id });
  }
}

function strike(world: WorldState, ctx: SimContext, field: MinefieldState, destroyed: Set<string>): void {
  const w = ctx.weapons[field.weapon];
  if (!w?.mine) return;
  const area = Math.PI * field.radiusM * field.radiusM;
  for (const unit of world.units) {
    if (field.mines <= 0) return;
    if (unit.side === field.side || !isShip(unit) || isSweeper(unit) || destroyed.has(unit.id)) continue;
    if (!isMoving(unit) || !inMinefield(field, unit.position)) continue;
    const sailedM = (unit.maxSpeedKph / 3.6) * world.tickSeconds;
    const p = 1 - Math.exp(-(field.mines / area) * w.mine.dangerWidthM * sailedM);
    const kills = unit.elements.map(() => 0);
    let hits = 0;
    unit.elements.forEach((e, i) => {
      for (let k = 0; k < e.count && field.mines > 0; k++) {
        if (!chance(world.rng, p)) continue;
        hits++;
        field.mines--;
        if (chance(world.rng, w.pk[e.targetClass] ?? 0)) kills[i]!++;
      }
    });
    if (hits === 0) continue;
    emit(world, "mineStrike", { unit: unit.id, field: field.id, hits, lost: kills.reduce((a, b) => a + b, 0) });
    if (!field.discovered) found(world, ctx, field, unit, "strike");
    if (applyLosses(world, ctx, unit, { shots: hits, kills, by: [] })) destroyed.add(unit.id);
  }
}

function sweep(world: WorldState, field: MinefieldState): void {
  if (!field.discovered || field.mines <= 0) return;
  const sweepers = world.units.filter((u) => u.side !== field.side && isShip(u) && isSweeper(u) && inMinefield(field, u.position));
  if (sweepers.length === 0) return;
  let rate = 0;
  for (const u of sweepers) rate += sweepRatePerHour(u);
  field.swept += (rate * world.tickSeconds) / 3600;
  const k = Math.min(field.mines, Math.floor(field.swept));
  if (k <= 0) return;
  field.swept -= k;
  field.mines -= k;
  emit(world, "minesSwept", { field: field.id, units: sweepers.map((u) => u.id), count: k, left: field.mines });
}

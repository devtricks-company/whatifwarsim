import { capRounds, inTheAir } from "../air/status";
import { chance, nextInt } from "../core/rng";
import { liftCapacityT } from "../naval/amphibious";
import type { ElementState, SimContext, UnitState, WorldState } from "../core/types";
import { emit } from "../core/world";
import { isShip } from "../naval/status";
import { capCargo } from "../supply/levels";
import { platformsAlive, strength } from "./strength";

/** Shots that landed on one unit (in a combat round, or a missile salvo arriving), and what they killed. */
export interface Incoming {
  shots: number;
  /** Kills per element, by index. */
  kills: number[];
  /** Units that fired at it, in firing order. */
  by: string[];
}

/**
 * Take what `hit` killed off the unit: its platforms, the share of its cargo
 * they carried, and (except for aircraft in the air and ships) add the
 * suppression of the shots it took. Emits `losses` (with the platforms lost
 * and who fired), and `unitBroken` when its strength falls below the
 * breakpoint: it halts, its orders are dropped and it stops firing.
 * Returns true when it has nothing left: it emits `unitDestroyed`, and the
 * caller takes it out of the world with `removeUnits`.
 *
 * Landing ships take the units aboard down with them: each platform aboard
 * is lost with the chance that the ship it was on was lost, the share of the
 * unit's lift that went (one RNG draw per platform; all of them once the
 * unit is gone). Their `losses` and `unitDestroyed` carry `aboard`: the
 * ship's id. A unit aboard that loses everything leaves the ship.
 */
export function applyLosses(world: WorldState, ctx: SimContext, unit: UnitState, hit: Incoming, aboard?: string): boolean {
  const aliveBefore = platformsAlive(unit);
  const liftBefore = unit.embarked.length > 0 ? liftCapacityT(unit) : 0;
  const lost: Record<string, number> = {};
  unit.elements.forEach((e, i) => {
    const k = Math.min(e.count, hit.kills[i] ?? 0);
    if (k <= 0) return;
    e.count -= k;
    capRounds(e);
    lost[e.platform] = (lost[e.platform] ?? 0) + k;
  });
  capCargo(unit);
  if (!inTheAir(unit) && !isShip(unit)) {
    unit.suppression = Math.min(1, unit.suppression + (hit.shots * ctx.combat.suppressionPerShot) / Math.max(1, aliveBefore));
  }
  const where = aboard ? { aboard } : {};
  if (Object.keys(lost).length > 0) emit(world, "losses", { unit: unit.id, lost, by: hit.by, ...where });
  const gone = platformsAlive(unit) === 0;
  if (liftBefore > 0) lossesAboard(world, ctx, unit, gone ? 1 : 1 - liftCapacityT(unit) / liftBefore, hit.by);
  if (gone) {
    emit(world, "unitDestroyed", { unit: unit.id, ...where });
    return true;
  }
  if (!unit.broken && strength(unit) < ctx.combat.breakpoint) {
    unit.broken = true;
    unit.orders = [];
    unit.firing = [];
    emit(world, "unitBroken", { unit: unit.id });
  }
  return false;
}

/** Losses among the units aboard a ship that lost `share` of its lift. */
function lossesAboard(world: WorldState, ctx: SimContext, ship: UnitState, share: number, by: string[]): void {
  if (!(share > 0)) return;
  const sunk = new Set<string>();
  for (const unit of ship.embarked) {
    const kills = unit.elements.map((e) => {
      if (share >= 1) return e.count;
      let k = 0;
      for (let i = 0; i < e.count; i++) if (chance(world.rng, share)) k++;
      return k;
    });
    if (applyLosses(world, ctx, unit, { shots: 0, kills, by }, ship.id)) sunk.add(unit.id);
  }
  if (sunk.size > 0) ship.embarked = ship.embarked.filter((u) => !sunk.has(u.id));
}

/** Take destroyed units out of the world and out of both sides' pictures of the enemy. */
export function removeUnits(world: WorldState, ids: ReadonlySet<string>): void {
  if (ids.size === 0) return;
  world.units = world.units.filter((u) => !ids.has(u.id));
  for (const side of ["attacker", "defender"] as const) world.contacts[side] = world.contacts[side].filter((c) => !ids.has(c.unit));
}

/** A platform chosen at random among those left (one RNG draw); returns its element's index, -1 if none. */
export function randomElement(world: WorldState, elements: readonly ElementState[], kills: readonly number[]): number {
  let left = 0;
  for (let i = 0; i < elements.length; i++) left += Math.max(0, elements[i]!.count - kills[i]!);
  if (left === 0) return -1;
  let k = nextInt(world.rng, left);
  for (let i = 0; i < elements.length; i++) {
    const n = Math.max(0, elements[i]!.count - kills[i]!);
    if (k < n) return i;
    k -= n;
  }
  return -1;
}

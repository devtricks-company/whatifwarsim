import { capRounds, inPlay, inTheAir, rangeBetweenM, roundsLeft } from "../air/status";
import { platformsAlive, strength } from "../combat/strength";
import { chance, nextInt } from "../core/rng";
import type { ElementState, SimContext, System, UnitState, WeaponSpec, WorldState } from "../core/types";
import { emit } from "../core/world";
import { isShip } from "../naval/status";
import { capCargo, reportShortages } from "../supply/levels";
import { clearSight, terrainFactorAt } from "../terrain/sight";

/** Shots that landed on one unit in a combat round, and what they killed. */
interface Incoming {
  shots: number;
  /** Kills per element, by index. */
  kills: number[];
  /** Units that fired at it, in firing order. */
  by: string[];
}

/**
 * Ground combat, resolved every `intervalSeconds`.
 *
 * Fire: every unit that is not broken fires each of its weapons at the best
 * target it can: an enemy unit its side sees now, within the weapon's range,
 * and (for direct-fire weapons) in the unit's own line of sight. Indirect
 * weapons (artillery) need no line of sight: any friendly unit seeing the
 * target is enough. A unit with an attack order fires at its target whenever
 * it can. Shots per round follow the weapon's rate of fire × the share of it
 * that becomes aimed shots in a sustained fight, cut by the unit's suppression; each shot kills one platform with the weapon's pk against it
 * × the range factor × the cover of the target's ground (× the moving-fire
 * factor if the firing unit is on the move). Direct fire picks the platforms
 * it is best against; indirect fire lands on platforms at random.
 *
 * Aircraft: flights on the ground at their base neither fire nor can be hit.
 * Ranges and sight lines count the cruise altitude. A flight's shots follow
 * `airborneFireShare`, ground fire at aircraft `airDefenseShare`; ground
 * cover and moving fire do not apply in the air, and aircraft are not
 * suppressed. Weapons with a load fire only the rounds they have left.
 *
 * Ships: sight lines run from and to their mast height. A ship's shots follow
 * the naval model's `fireShare` (at aircraft, `airDefenseShare`), and under
 * way its `movingFireFactor` applies instead of the combat model's. A ship
 * at sea has no cover, and ships are not suppressed.
 *
 * All units fire before losses are applied, so fire is simultaneous within a
 * round. Every shot received adds suppression, which wears off with a
 * half-life. A unit whose strength falls below the breakpoint is broken: it
 * halts (all its orders are dropped), stops firing and can no longer be
 * ordered to attack; it can still be ordered to move, e.g. to pull back.
 * A unit with nothing left is removed from the world.
 *
 * Ammunition: weapons with a load fire only the shots they have left. A land
 * unit reports `ammoLow` / `ammoOut` (with the `weapon`) when one of its
 * weapons falls below the supply model's low level or runs dry. Platforms lost
 * take their share of a supply unit's cargo with them.
 *
 * Events: `fireOpened` (a unit starts firing at a target), `losses` (with the
 * platforms lost and who fired), `unitBroken`, `unitDestroyed`, `ammoLow`, `ammoOut`.
 */
export const combat: System = (world, ctx) => {
  const model = ctx.combat;
  const every = Math.max(1, Math.round(model.intervalSeconds / world.tickSeconds));
  if (world.tick % every !== 0) return;
  const roundSeconds = every * world.tickSeconds;

  const byId = new Map(world.units.map((u) => [u.id, u]));
  const incoming = new Map<string, Incoming>();
  for (const shooter of world.units) {
    fire(world, ctx, shooter, byId, incoming, roundSeconds);
    // Flights rearm at their base and say so when they turn for home; land units report running short.
    if (shooter.firing.length > 0) reportShortages(world, shooter, ctx.supply);
  }

  const decay = Math.pow(0.5, roundSeconds / model.suppressionHalfLifeSeconds);
  const destroyed = new Set<string>();
  for (const unit of world.units) {
    unit.suppression *= decay;
    const hit = incoming.get(unit.id);
    if (!hit) continue;
    const aliveBefore = platformsAlive(unit);
    const airborne = inTheAir(unit);
    const lost: Record<string, number> = {};
    unit.elements.forEach((e, i) => {
      const k = Math.min(e.count, hit.kills[i] ?? 0);
      if (k <= 0) return;
      e.count -= k;
      capRounds(e);
      lost[e.platform] = (lost[e.platform] ?? 0) + k;
    });
    capCargo(unit);
    if (!airborne && !isShip(unit)) unit.suppression = Math.min(1, unit.suppression + (hit.shots * model.suppressionPerShot) / Math.max(1, aliveBefore));
    if (Object.keys(lost).length > 0) emit(world, "losses", { unit: unit.id, lost, by: hit.by });
    if (platformsAlive(unit) === 0) {
      destroyed.add(unit.id);
      emit(world, "unitDestroyed", { unit: unit.id });
    } else if (!unit.broken && strength(unit) < model.breakpoint) {
      unit.broken = true;
      unit.orders = [];
      unit.firing = [];
      emit(world, "unitBroken", { unit: unit.id });
    }
  }

  if (destroyed.size > 0) {
    world.units = world.units.filter((u) => !destroyed.has(u.id));
    for (const side of ["attacker", "defender"] as const) world.contacts[side] = world.contacts[side].filter((c) => !destroyed.has(c.unit));
  }
};

function fire(world: WorldState, ctx: SimContext, shooter: UnitState, byId: Map<string, UnitState>, incoming: Map<string, Incoming>, roundSeconds: number): void {
  const before = new Set(shooter.firing.map((f) => f.target));
  shooter.firing = [];
  if (shooter.broken || shooter.elements.length === 0 || !inPlay(shooter)) return;

  const candidates: UnitState[] = [];
  for (const c of world.contacts[shooter.side]) {
    const u = c.inSight ? byId.get(c.unit) : undefined;
    if (u && u.elements.length > 0 && inPlay(u)) candidates.push(u);
  }
  if (candidates.length === 0) return;

  const model = ctx.combat;
  const first = shooter.orders[0];
  const preferred = first?.kind === "attack" ? first.target : null;
  const flying = inTheAir(shooter);
  const ship = isShip(shooter);
  const movingFactor = !flying && isMoving(shooter) ? (ship ? ctx.naval.movingFireFactor : model.movingFireFactor) : 1;
  const rateFactor = 1 - (1 - model.suppressedFireFactor) * shooter.suppression;
  const sight = new Map<string, boolean>();
  const inSight = (t: UnitState) => {
    let clear = sight.get(t.id);
    if (clear === undefined) {
      clear = clearSight(ctx, shooter, t);
      sight.set(t.id, clear);
    }
    return clear;
  };

  for (const element of shooter.elements) {
    if (element.count <= 0) continue;
    for (const mount of element.weapons) {
      const w = ctx.weapons[mount.weapon];
      if (!w || roundsLeft(mount) <= 0) continue;
      const target = chooseTarget(ctx, shooter, w, candidates, preferred, incoming, inSight);
      if (!target) continue;

      // Engaging the target, even in a round where no aimed shot comes off.
      if (!shooter.firing.some((f) => f.target === target.unit.id && f.indirect === w.indirect)) {
        shooter.firing.push({ target: target.unit.id, indirect: w.indirect });
        if (!before.has(target.unit.id)) {
          before.add(target.unit.id);
          emit(world, "fireOpened", { unit: shooter.id, target: target.unit.id, indirect: w.indirect });
        }
      }

      const targetFlying = inTheAir(target.unit);
      const share = flying
        ? ctx.air.airborneFireShare
        : targetFlying
          ? ctx.air.airDefenseShare
          : ship
            ? ctx.naval.fireShare
            : w.indirect
              ? model.indirectFireShare
              : model.directFireShare;
      const expected = (element.count * mount.count * w.ratePerMin * share * roundSeconds * rateFactor) / 60;
      let shots = Math.floor(expected);
      if (chance(world.rng, expected - shots)) shots++;
      shots = Math.min(shots, roundsLeft(mount));
      if (shots === 0) continue;
      if (mount.rounds !== undefined) mount.rounds -= shots;

      let hit = incoming.get(target.unit.id);
      if (!hit) {
        hit = { shots: 0, kills: target.unit.elements.map(() => 0), by: [] };
        incoming.set(target.unit.id, hit);
      }
      hit.shots += shots;
      if (!hit.by.includes(shooter.id)) hit.by.push(shooter.id);

      const rangeFactor = 1 - (1 - model.pkAtMaxRange) * (target.distanceM / w.maxRangeM);
      const cover = targetFlying ? 1 : terrainFactorAt(ctx.grid, model.cover, target.unit.position);
      const factor = rangeFactor * cover * movingFactor;
      for (let s = 0; s < shots; s++) {
        const i = w.indirect ? randomElement(world, target.unit.elements, hit.kills) : bestElement(w, target.unit.elements, hit.kills);
        if (i < 0) break;
        if (chance(world.rng, (w.pk[target.unit.elements[i]!.targetClass] ?? 0) * factor)) hit.kills[i]!++;
      }
    }
  }
}

/**
 * The target for one weapon: the attack order's target if the weapon can
 * reach and hurt it, otherwise the reachable target it can do most harm to
 * (platforms left × pk); ties go to the target the side saw first.
 */
function chooseTarget(
  ctx: SimContext,
  shooter: UnitState,
  w: WeaponSpec,
  candidates: readonly UnitState[],
  preferred: string | null,
  incoming: Map<string, Incoming>,
  inSight: (t: UnitState) => boolean,
): { unit: UnitState; distanceM: number } | null {
  let best: { unit: UnitState; distanceM: number } | null = null;
  let bestScore = 0;
  for (const unit of candidates) {
    const d = rangeBetweenM(ctx, shooter, unit);
    if (d < w.minRangeM || d > w.maxRangeM) continue;
    const kills = incoming.get(unit.id)?.kills;
    let score = 0;
    unit.elements.forEach((e, i) => {
      score += Math.max(0, e.count - (kills?.[i] ?? 0)) * (w.pk[e.targetClass] ?? 0);
    });
    if (!(score > 0)) continue;
    if (!w.indirect && !inSight(unit)) continue;
    if (unit.id === preferred) return { unit, distanceM: d };
    if (score > bestScore) {
      best = { unit, distanceM: d };
      bestScore = score;
    }
  }
  return best;
}

/** Index of the element with platforms left that the weapon is most likely to kill; -1 if none. */
function bestElement(w: WeaponSpec, elements: readonly ElementState[], kills: readonly number[]): number {
  let best = -1;
  let bestPk = 0;
  elements.forEach((e, i) => {
    const pk = w.pk[e.targetClass] ?? 0;
    if (e.count - kills[i]! > 0 && pk > bestPk) {
      best = i;
      bestPk = pk;
    }
  });
  return best;
}

/** A platform chosen at random among those left (one RNG draw); returns its element's index, -1 if none. */
function randomElement(world: WorldState, elements: readonly ElementState[], kills: readonly number[]): number {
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

/** A land unit or ship on the move: carrying out a move, or closing on an attack target. */
export function isMoving(unit: UnitState): boolean {
  const o = unit.orders[0];
  if (!o || o.next === 0 || o.next >= o.path.length) return false;
  return o.kind === "move" || (o.kind === "attack" && !o.engaged);
}

import { inPlay, inTheAir, rangeBetweenM, roundsLeft } from "../air/status";
import { applyLosses, randomElement, removeUnits, type Incoming } from "../combat/losses";
import { chance } from "../core/rng";
import type { ElementState, MissileSpec, MissileState, SimContext, System, UnitState, WeaponMount, WeaponSpec, WorldState } from "../core/types";
import { emit } from "../core/world";
import { isShip } from "../naval/status";
import { reportShortages } from "../supply/levels";
import { clearSight, terrainFactorAt } from "../terrain/sight";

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
 * Missiles in flight (weapons with a `missile` spec: anti-ship missiles):
 * instead of shots that land at once, each platform launches a salvo of
 * `salvo` missiles at the target, which fly to it in the `missiles` system.
 * Only whole salvos are fired: missiles short of a salvo wait for more.
 * Like artillery they need no line of sight from the shooter, only a target
 * its side sees now, so a ship can fire beyond its own horizon at a ship that
 * another unit spots. A unit fires at a target again only once none of its
 * missiles of that weapon are still flying at it (shoot, look, shoot).
 * Rate of fire, fire shares, the range factor and the moving-fire factor do
 * not apply to launches. A land unit launches only at a halt (a ship fires
 * under way, an aircraft in flight).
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
 * Events: `fireOpened` (a unit starts firing at a target), `missilesLaunched`
 * (with the `missile` salvo's id, `weapon` and `count`), `losses` (with the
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
    const launched = fire(world, ctx, shooter, byId, incoming, roundSeconds);
    // Flights rearm at their base and say so when they turn for home; land units and ships report running short.
    if (shooter.firing.length > 0 || launched) reportShortages(world, shooter, ctx.supply);
  }

  const decay = Math.pow(0.5, roundSeconds / model.suppressionHalfLifeSeconds);
  const destroyed = new Set<string>();
  for (const unit of world.units) {
    unit.suppression *= decay;
    const hit = incoming.get(unit.id);
    if (hit && applyLosses(world, ctx, unit, hit)) destroyed.add(unit.id);
  }
  removeUnits(world, destroyed);
};

/** One round of a unit's fire; returns whether it launched missiles. */
function fire(world: WorldState, ctx: SimContext, shooter: UnitState, byId: Map<string, UnitState>, incoming: Map<string, Incoming>, roundSeconds: number): boolean {
  const before = new Set(shooter.firing.map((f) => f.target));
  shooter.firing = [];
  if (shooter.broken || shooter.elements.length === 0 || !inPlay(shooter)) return false;

  const candidates: UnitState[] = [];
  for (const c of world.contacts[shooter.side]) {
    const u = c.inSight ? byId.get(c.unit) : undefined;
    if (u && u.elements.length > 0 && inPlay(u)) candidates.push(u);
  }
  if (candidates.length === 0) return false;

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
  // Launchers on land have to stop to fire.
  const canLaunch = flying || ship || !isMoving(shooter);
  // Targets each of its missile weapons still has missiles flying at, as `weapon>target`; salvos launched this round.
  const inFlight = new Set(world.missiles.filter((m) => m.shooter === shooter.id).map((m) => `${m.weapon}>${m.target}`));
  const salvos = new Map<string, MissileState>();

  for (const element of shooter.elements) {
    if (element.count <= 0) continue;
    for (const mount of element.weapons) {
      const w = ctx.weapons[mount.weapon];
      // Mines are laid, never fired.
      if (!w || w.mine || roundsLeft(mount) <= 0 || (w.missile && !canLaunch)) continue;
      const busy = w.missile ? (t: UnitState) => inFlight.has(`${mount.weapon}>${t.id}`) : null;
      const target = chooseTarget(ctx, shooter, w, candidates, preferred, incoming, inSight, busy);
      if (!target) continue;
      if (w.missile) {
        launch(world, shooter, element, mount, w.missile, target.unit, salvos);
        continue;
      }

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
  for (const m of salvos.values()) emit(world, "missilesLaunched", { unit: shooter.id, target: m.target, missile: m.id, weapon: m.weapon, count: m.fired });
  return salvos.size > 0;
}

/**
 * Launch one element's salvo of `spec.salvo` missiles per platform at the
 * target: as many whole salvos as it has missiles for. Salvos of the same
 * weapon at the same target in one round fly together.
 */
function launch(
  world: WorldState,
  shooter: UnitState,
  element: ElementState,
  mount: WeaponMount,
  spec: MissileSpec,
  target: UnitState,
  salvos: Map<string, MissileState>,
): void {
  let n = Math.min(spec.salvo * element.count, roundsLeft(mount));
  n -= n % spec.salvo;
  if (!(n > 0)) return;
  if (mount.rounds !== undefined) mount.rounds -= n;
  const key = `${mount.weapon}>${target.id}`;
  let m = salvos.get(key);
  if (!m) {
    m = {
      id: `m${world.nextMissileId++}`,
      side: shooter.side,
      weapon: mount.weapon,
      shooter: shooter.id,
      target: target.id,
      position: { lon: shooter.position.lon, lat: shooter.position.lat },
      fired: 0,
      count: 0,
      flownM: 0,
      spotted: false,
    };
    salvos.set(key, m);
    world.missiles.push(m);
  }
  m.fired += n;
  m.count += n;
}

/**
 * The target for one weapon: the attack order's target if the weapon can
 * reach and hurt it, otherwise the reachable target it can do most harm to
 * (platforms left × pk); ties go to the target the side saw first. Direct
 * fire needs the shooter's own line of sight; artillery and missiles in flight
 * do not. Targets `busy` says the weapon already has missiles flying at are
 * skipped.
 */
function chooseTarget(
  ctx: SimContext,
  shooter: UnitState,
  w: WeaponSpec,
  candidates: readonly UnitState[],
  preferred: string | null,
  incoming: Map<string, Incoming>,
  inSight: (t: UnitState) => boolean,
  busy: ((t: UnitState) => boolean) | null,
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
    if (busy?.(unit)) continue;
    if (!w.indirect && !w.missile && !inSight(unit)) continue;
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

/** A land unit or ship on the move: following the route of a move, lay-mines, land or embark order, or closing on an attack target. */
export function isMoving(unit: UnitState): boolean {
  const o = unit.orders[0];
  if (!o || o.next === 0 || o.next >= o.path.length) return false;
  return o.kind === "move" || o.kind === "layMines" || o.kind === "land" || o.kind === "embark" || (o.kind === "attack" && !o.engaged);
}

import { altitudeM, inPlay, inTheAir, roundsLeft } from "../air/status";
import { applyLosses, randomElement, removeUnits } from "../combat/losses";
import { distanceM, interpolateGreatCircle } from "../core/geo";
import { chance } from "../core/rng";
import type { GeoPoint, MissileSpec, MissileState, SimContext, System, UnitState, WeaponSpec, WorldState } from "../core/types";
import { emit } from "../core/world";
import { reportShortages } from "../supply/levels";
import { clearSight, terrainFactorAt } from "../terrain/sight";

/**
 * Missiles in flight, every tick. The combat system launches them; here each
 * salvo flies at its weapon's speed toward where its target is now (it homes
 * on it), and enemy defences shoot at it on the way.
 *
 * Seeing a missile: an enemy unit sees a salvo when one of its sensors that
 * detects missiles has it within its range × the missile's signature factor,
 * with a clear sight line to the missile's flight height (so a sea-skimmer
 * stays under a ship's radar horizon until late). No roll: defences are on
 * alert. `spotted` records whether the other side sees it.
 *
 * Shooting it down: every enemy unit that sees it (not broken) fires each
 * weapon that can kill missiles (pk against "missile") for as long as the
 * salvo was within the weapon's range band during the tick, at the weapon's
 * full rate of fire (point defence fires as fast as it can), cut by the
 * unit's suppression. Each shot kills one missile with that pk, and stops
 * once none are left. Rounds come off its load.
 *
 * Arrival: the missiles left each pick a platform of the target at random and
 * kill it with the weapon's pk against it × the cover of its ground; losses
 * are applied at once, as in combat. A salvo whose target is gone (destroyed,
 * or a flight that landed) is lost, and so is one that has flown its weapon's
 * maximum range without arriving.
 *
 * Events: `missilesSpotted` (the other `side` first sees the salvo),
 * `missilesShotDown` (with `count` killed, `left`, and the units that fired
 * `by`), `missilesArrived` (with `count` arriving and `hits`), `missilesLost`
 * (with `reason`: "target" or "range"), and from arrivals `losses`,
 * `unitBroken` and `unitDestroyed`. Every one carries the salvo's `missile`
 * id, the `unit` that fired it and its `target`.
 */
export const missiles: System = (world, ctx) => {
  if (world.missiles.length === 0) return;
  const byId = new Map(world.units.map((u) => [u.id, u]));
  const destroyed = new Set<string>();
  world.missiles = world.missiles.filter((m) => fly(world, ctx, m, byId, destroyed));
  removeUnits(world, destroyed);
};

/** One tick of a salvo's flight; returns whether it is still flying. */
function fly(world: WorldState, ctx: SimContext, m: MissileState, byId: Map<string, UnitState>, destroyed: Set<string>): boolean {
  const w = ctx.weapons[m.weapon];
  const spec = w?.missile;
  const target = byId.get(m.target);
  const about = { missile: m.id, unit: m.shooter, target: m.target };
  if (!w || !spec || !target || destroyed.has(target.id) || !inPlay(target)) {
    emit(world, "missilesLost", { ...about, count: m.count, reason: "target" });
    return false;
  }

  const d = distanceM(m.position, target.position);
  const stepM = Math.min(d, spec.speedMps * world.tickSeconds, Math.max(0, w.maxRangeM - m.flownM));
  const arrives = stepM >= d;
  const end: GeoPoint = arrives ? { lon: target.position.lon, lat: target.position.lat } : interpolateGreatCircle(m.position, target.position, stepM / d);

  defend(world, ctx, m, spec, end, stepM / spec.speedMps);
  m.position = end;
  m.flownM += stepM;
  if (m.count <= 0) return false;
  if (arrives) {
    strike(world, ctx, m, w, target, destroyed);
    return false;
  }
  if (m.flownM >= w.maxRangeM) {
    emit(world, "missilesLost", { ...about, count: m.count, reason: "range" });
    return false;
  }
  return true;
}

/** Enemy defences see and shoot at the salvo as it flies from where it is to `end` over `seconds`. */
function defend(world: WorldState, ctx: SimContext, m: MissileState, spec: MissileSpec, end: GeoPoint, seconds: number): void {
  const at = { position: end, flight: null, heightM: spec.heightM };
  let spotted = false;
  let killed = 0;
  const by: string[] = [];
  for (const unit of world.units) {
    if (unit.side === m.side || unit.elements.length === 0 || !inPlay(unit)) continue;
    if (!seesMissile(ctx, unit, at, spec)) continue;
    spotted = true;
    if (unit.broken) continue;
    const d0 = distanceM(unit.position, m.position);
    const d1 = distanceM(unit.position, end);
    const rateFactor = 1 - (1 - ctx.combat.suppressedFireFactor) * unit.suppression;
    let fired = false;
    for (const e of unit.elements) {
      if (e.count <= 0) continue;
      for (const mount of e.weapons) {
        if (m.count - killed <= 0) break;
        const iw = ctx.weapons[mount.weapon];
        const pk = iw?.pk.missile ?? 0;
        if (!iw || !(pk > 0) || roundsLeft(mount) <= 0) continue;
        const inReach = secondsInBand(d0, d1, iw.minRangeM, iw.maxRangeM, seconds);
        if (!(inReach > 0)) continue;
        const expected = (e.count * mount.count * iw.ratePerMin * rateFactor * inReach) / 60;
        let shots = Math.floor(expected);
        if (chance(world.rng, expected - shots)) shots++;
        shots = Math.min(shots, roundsLeft(mount));
        let n = 0;
        for (; n < shots && m.count - killed > 0; n++) if (chance(world.rng, pk)) killed++;
        if (n === 0) continue;
        if (mount.rounds !== undefined) mount.rounds -= n;
        fired = true;
      }
    }
    if (fired) {
      by.push(unit.id);
      reportShortages(world, unit, ctx.supply);
    }
  }
  const about = { missile: m.id, unit: m.shooter, target: m.target };
  if (spotted && !m.spotted) emit(world, "missilesSpotted", { ...about, side: m.side === "attacker" ? "defender" : "attacker", count: m.count });
  m.spotted = spotted;
  if (killed > 0) {
    m.count -= killed;
    emit(world, "missilesShotDown", { ...about, count: killed, left: m.count, by });
  }
}

/** The salvo reaches its target: each missile left gets one try at a platform of it. */
function strike(world: WorldState, ctx: SimContext, m: MissileState, w: WeaponSpec, target: UnitState, destroyed: Set<string>): void {
  const kills = target.elements.map(() => 0);
  const cover = inTheAir(target) ? 1 : terrainFactorAt(ctx.grid, ctx.combat.cover, target.position);
  let hits = 0;
  for (let i = 0; i < m.count; i++) {
    const k = randomElement(world, target.elements, kills);
    if (k < 0) break;
    if (chance(world.rng, (w.pk[target.elements[k]!.targetClass] ?? 0) * cover)) {
      kills[k]!++;
      hits++;
    }
  }
  emit(world, "missilesArrived", { missile: m.id, unit: m.shooter, target: target.id, count: m.count, hits });
  if (applyLosses(world, ctx, target, { shots: m.count, kills, by: [m.shooter] })) destroyed.add(target.id);
}

/**
 * Whether `unit` sees a missile at `at` (flying at `spec.heightM`): a sensor
 * that detects missiles has it within range × its signature factor, and (for a
 * line-of-sight sensor) a clear sight line to it.
 */
export function seesMissile(ctx: SimContext, unit: UnitState, at: { position: GeoPoint; flight: null; heightM: number }, spec: MissileSpec): boolean {
  const ground = distanceM(unit.position, at.position);
  const d = inTheAir(unit) ? Math.hypot(ground, altitudeM(ctx, unit) - spec.heightM) : ground;
  const factor = ctx.detection.signatureFactor[spec.signature];
  let clear: boolean | null = null;
  for (const sensor of unit.sensors) {
    if (!sensor.detects.includes("missile") || !(d < sensor.rangeM * factor)) continue;
    if (!sensor.lineOfSight) return true;
    clear ??= clearSight(ctx, unit, at);
    if (clear) return true;
  }
  return false;
}

/**
 * Seconds of a stretch of `seconds` during which the distance, running evenly
 * from `d0` to `d1`, lies between `lo` and `hi` (a weapon's range band).
 */
export function secondsInBand(d0: number, d1: number, lo: number, hi: number, seconds: number): number {
  const a = Math.min(d0, d1);
  const b = Math.max(d0, d1);
  if (b - a < 1e-9) return a >= lo && a <= hi ? seconds : 0;
  const overlap = Math.min(b, hi) - Math.max(a, lo);
  return overlap > 0 ? (seconds * overlap) / (b - a) : 0;
}

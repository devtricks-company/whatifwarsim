import { inPlay, inTheAir, rangeBetweenM } from "../air/status";
import { chance } from "../core/rng";
import { SIDES, type Contact, type GeoPoint, type SideId, type SimContext, type System, type UnitState, type WorldState } from "../core/types";
import { emit } from "../core/world";
import { clearSight, terrainFactorAt } from "../terrain/sight";

/**
 * Sensors and fog of war.
 *
 * Every `scanSeconds` each side looks for the other side's units. Each side
 * pools what its units see into one picture (`world.contacts[side]`):
 * - A target not yet in sight is spotted with the chance `sightChance` gives
 *   (one draw per observer, from the world RNG): high close in, falling to 0
 *   at the edge of the range.
 * - A target already in sight stays in sight as long as some unit can still
 *   see it (in range and line of sight), so contacts do not flicker.
 * - A contact that is no longer seen keeps its last known position for
 *   `memorySeconds`, then is dropped.
 *
 * Flights on the ground at their base neither look nor can be seen. Aircraft
 * in the air look from, and are seen at, the cruise altitude, so hills hide
 * them less; ground cover does not hide them at all. Ships look from, and
 * show up to, their mast height, so the horizon decides how far ships see
 * each other (see `clearSight`).
 *
 * Events: `contactGained` and `contactLost`, with the side that gained or lost
 * sight and the enemy unit.
 */
export const sensors: System = (world, ctx) => {
  const every = Math.max(1, Math.round(ctx.detection.scanSeconds / world.tickSeconds));
  if (world.tick % every !== 0) return;
  for (const side of SIDES) scan(world, ctx, side);
};

function scan(world: WorldState, ctx: SimContext, side: SideId): void {
  const previous = new Map(world.contacts[side].map((c) => [c.unit, c]));
  const observers = world.units.filter((u) => u.side === side && u.sensors.length > 0 && inPlay(u));

  const seen = new Map<string, GeoPoint>();
  for (const target of world.units) {
    if (target.side === side || !inPlay(target)) continue;
    const tracking = previous.get(target.id)?.inSight === true;
    for (const observer of observers) {
      const p = sightChance(ctx, observer, target);
      if (p > 0 && (tracking || chance(world.rng, p))) {
        seen.set(target.id, { lon: target.position.lon, lat: target.position.lat });
        break;
      }
    }
  }

  const next: Contact[] = [];
  for (const c of world.contacts[side]) {
    const position = seen.get(c.unit);
    if (position) {
      if (!c.inSight) emit(world, "contactGained", { side, unit: c.unit });
      next.push({ ...c, position, lastSeen: world.time, inSight: true });
      seen.delete(c.unit);
      continue;
    }
    if (c.inSight) emit(world, "contactLost", { side, unit: c.unit });
    // Units that no longer exist are forgotten at once.
    if (world.time - c.lastSeen <= ctx.detection.memorySeconds && world.units.some((u) => u.id === c.unit)) next.push({ ...c, inSight: false });
  }
  for (const [unit, position] of seen) {
    next.push({ unit, position, firstSeen: world.time, lastSeen: world.time, inSight: true });
    emit(world, "contactGained", { side, unit });
  }
  world.contacts[side] = next;
}

/**
 * Chance (0–1) that `observer` spots `target` in one look, using its best
 * sensor. For each sensor that can detect the target's class, the range is
 * its listed range × the target's signature factor × (for line-of-sight
 * sensors, and a target on the ground) the concealment of the target's
 * ground (none at sea). Out of range or out of sight (`clearSight`: hills,
 * cover, the horizon): 0. Within range:
 * 1 − (distance ÷ range)², so 75 % at half range. Distance counts the height
 * of aircraft (see `rangeBetweenM`).
 */
export function sightChance(ctx: SimContext, observer: UnitState, target: UnitState): number {
  const model = ctx.detection;
  const d = rangeBetweenM(ctx, observer, target);
  const signature = model.signatureFactor[target.signature];
  let concealment: number | null = null;
  let clear: boolean | null = null;
  let best = 0;
  for (const sensor of observer.sensors) {
    if (!sensor.detects.includes(target.targetClass)) continue;
    let range = sensor.rangeM * signature;
    if (sensor.lineOfSight) {
      concealment ??= inTheAir(target) ? 1 : terrainFactorAt(ctx.grid, model.concealment, target.position);
      range *= concealment;
    }
    if (!(range > 0) || d >= range) continue;
    if (sensor.lineOfSight) {
      clear ??= clearSight(ctx, observer, target);
      if (!clear) continue;
    }
    const r = d / range;
    best = Math.max(best, 1 - r * r);
  }
  return best;
}

import { distanceM } from "../core/geo";
import type { ElementState, FlightState, SimContext, UnitState, WeaponMount } from "../core/types";
import { fullRounds } from "../supply/levels";

/** In the air: flying its orders or flying home. Land units never are. */
export function inTheAir(unit: Pick<UnitState, "flight">): boolean {
  const s = unit.flight?.status;
  return s === "airborne" || s === "returning";
}

/**
 * Over the theater, so it can see, be seen, fire and be hit: every land unit,
 * and a flight while it is in the air. A flight on the ground at its base is
 * out of play (attacks on airfields come later).
 */
export function inPlay(unit: Pick<UnitState, "flight">): boolean {
  return unit.flight === null || inTheAir(unit);
}

/** Height above the ground a flight flies at: its own (helicopters fly low), or the air model's cruise altitude. */
export function flightAltitudeM(ctx: SimContext, flight: Pick<FlightState, "altitudeM">): number {
  return flight.altitudeM ?? ctx.air.cruiseAltitudeM;
}

/** Height above the ground: a flight's altitude while it is in the air, 0 otherwise. */
export function altitudeM(ctx: SimContext, unit: Pick<UnitState, "flight">): number {
  return inTheAir(unit) ? flightAltitudeM(ctx, unit.flight!) : 0;
}

/**
 * Height of a unit's eyes and sensors above the ground (or the sea), metres:
 * its altitude in the air, a ship's mast height, otherwise the detection
 * model's observer height.
 */
export function eyeHeightM(ctx: SimContext, unit: Pick<UnitState, "flight" | "heightM">): number {
  if (inTheAir(unit)) return altitudeM(ctx, unit);
  return unit.heightM ?? ctx.detection.observerHeightM;
}

/**
 * Height above the ground (or the sea) of what has to be visible to see a
 * unit, metres: its altitude in the air, a ship's mast height, otherwise the
 * detection model's target height.
 */
export function bodyHeightM(ctx: SimContext, unit: Pick<UnitState, "flight" | "heightM">): number {
  if (inTheAir(unit)) return altitudeM(ctx, unit);
  return unit.heightM ?? ctx.detection.targetHeightM;
}

/**
 * Distance between two units counting the height between them (aircraft fly
 * at their altitude), metres. Only √ is added to the great-circle distance.
 */
export function rangeBetweenM(ctx: SimContext, a: Pick<UnitState, "position" | "flight">, b: Pick<UnitState, "position" | "flight">): number {
  const d = distanceM(a.position, b.position);
  const h = altitudeM(ctx, a) - altitudeM(ctx, b);
  return h === 0 ? d : Math.sqrt(d * d + h * h);
}

/** Rounds a mount can still fire: all of them for a weapon without a load. */
export function roundsLeft(mount: WeaponMount): number {
  return mount.rounds ?? Infinity;
}

/** Refill every weapon that has a load (a flight back at its base). */
export function rearm(unit: Pick<UnitState, "elements">): void {
  for (const e of unit.elements) for (const m of e.weapons) if (m.load !== undefined) m.rounds = fullRounds(e, m);
}

/** After losses: the platforms left carry at most full loads (those lost had fired theirs first). */
export function capRounds(element: ElementState): void {
  for (const m of element.weapons) if (m.load !== undefined && m.rounds !== undefined) m.rounds = Math.min(m.rounds, fullRounds(element, m));
}

/** Has weapons with a load, and all of them are empty: a flight goes home to rearm. */
export function outOfWeapons(unit: Pick<UnitState, "elements">): boolean {
  let loaded = false;
  for (const e of unit.elements) {
    if (e.count <= 0) continue;
    for (const m of e.weapons) {
      if (m.load === undefined) continue;
      loaded = true;
      if (roundsLeft(m) > 0) return false;
    }
  }
  return loaded;
}

/** Seconds a flight needs to fly from where it is to its base. */
export function secondsHome(unit: Pick<UnitState, "position">, flight: Pick<FlightState, "base" | "cruiseKph">): number {
  return distanceM(unit.position, flight.base) / (flight.cruiseKph / 3.6);
}

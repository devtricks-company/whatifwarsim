import { distanceM, interpolateGreatCircle } from "../core/geo";
import type { AiModel, GeoPoint, ObjectiveState, SideId, SimContext, UnitState, WorldState } from "../core/types";
import { isShip } from "../naval/status";
import type { OrderSpec } from "../orders/commands";
import { holdsGround } from "../systems/victory";
import { byDistanceFrom, firesFromWhereItIs, fitToAttack, indirectRangeM, middle, nearest } from "./common";

/**
 * What a side the computer plays on the attack sets out to do at one review.
 *
 * - Its target is the objective it does not hold (or holds but is contested)
 *   nearest the middle of its force; with none left to take, where it last
 *   saw the enemy land unit nearest that middle; with none known, or once the
 *   attacker holds as many objectives as it needs to win, it has no target
 *   and holds where it is.
 * - On each objective it holds, the manoeuvre unit nearest the centre, if one
 *   is inside, stays as its garrison.
 * - The force is its other manoeuvre units: land units that can take ground,
 *   carry no cargo and have no artillery or missiles.
 */
export interface AttackPlan {
  /** Where the force is headed; null: it holds where it is. */
  target: GeoPoint | null;
  /** The objective it is headed for, if any. */
  objective: ObjectiveState | null;
  /** Else the enemy unit it is headed for, if any. */
  enemy: string | null;
  /** The objective each garrison stays on, by unit id. */
  garrisons: Map<string, ObjectiveState>;
  /** How far the force's median unit (of an even number, the further of the two in the middle) is from the target, metres. */
  front: number;
}

/** A unit that closes with the enemy and takes ground: a land unit that can hold ground, carries no cargo and has no artillery or missiles. */
export function isManoeuvre(ctx: SimContext, u: UnitState): boolean {
  return holdsGround(u) && u.cargo === null && !firesFromWhereItIs(ctx, u);
}

/** A unit whose artillery or mortars support the force from behind it: it moves up to keep the target in reach. */
export function isArtillery(ctx: SimContext, u: UnitState): boolean {
  return holdsGround(u) && u.cargo === null && indirectRangeM(ctx, u) > 0;
}

export function planAttack(world: WorldState, ctx: SimContext, side: SideId, own: readonly UnitState[]): AttackPlan {
  const manoeuvre = own.filter((u) => isManoeuvre(ctx, u));
  const garrisons = new Map<string, ObjectiveState>();
  for (const o of world.objectives) {
    if (o.holder !== side) continue;
    const inside = manoeuvre.filter((u) => !garrisons.has(u.id) && distanceM(u.position, o.position) <= o.radiusM).sort(byDistanceFrom(o.position))[0];
    if (inside) garrisons.set(inside.id, o);
  }
  const force = manoeuvre.filter((u) => !garrisons.has(u.id));
  const plan: AttackPlan = { target: null, objective: null, enemy: null, garrisons, front: 0 };
  if (force.length === 0) return plan;
  const v = world.victory;
  if (side === "attacker" && v && world.objectives.filter((o) => o.holder === side).length >= v.rules.needed) return plan;
  const centre = middle(force.map((u) => u.position));
  const objective = nearest(
    world.objectives.filter((o) => o.holder !== side || o.contested),
    centre,
  );
  if (objective) {
    plan.objective = objective;
    plan.target = { ...objective.position };
  } else {
    const ground = new Set(world.units.filter((u) => u.side !== side && !u.flight && !isShip(u)).map((u) => u.id));
    const contact = nearest(
      world.contacts[side].filter((c) => ground.has(c.unit)),
      centre,
    );
    if (!contact) return plan;
    plan.enemy = contact.unit;
    plan.target = { ...contact.position };
  }
  const distances = force.map((u) => distanceM(u.position, plan.target!)).sort((a, b) => a - b);
  plan.front = distances[Math.floor(distances.length / 2)]!;
  return plan;
}

type Order = (unit: UnitState, orders: OrderSpec[], reason: "advance" | "moveUp", about?: string) => boolean;

/**
 * A manoeuvre unit's move forward, if it has nothing else to do: one bound
 * (`boundM`) nearer the target, unless it is there already (inside the
 * objective's inner half; near the enemy's last known position), is
 * `cohesionM` nearer it than the force's median unit (it waits for the
 * others), or is not fit to attack. True if it was sent.
 */
export function advance(ctx: SimContext, doctrine: AiModel, plan: AttackPlan, unit: UnitState, order: Order): boolean {
  const target = plan.target;
  if (!target || !fitToAttack(ctx, doctrine, unit)) return false;
  const d = distanceM(unit.position, target);
  const there = plan.objective ? d <= plan.objective.radiusM / 2 : d <= doctrine.engageRadiusM;
  if (there || d < plan.front - doctrine.cohesionM) return false;
  return stepToward(unit, target, Math.min(doctrine.boundM, d), d, "advance", plan, order);
}

/**
 * An artillery unit's move up, if it has nothing else to do: once the target
 * is beyond 80% of its reach, one bound toward it, to 60% of its reach, but
 * never nearer the target than the force's median unit. True if it was sent.
 */
export function moveUp(ctx: SimContext, doctrine: AiModel, plan: AttackPlan, unit: UnitState, order: Order): boolean {
  const target = plan.target;
  if (!target) return false;
  const reach = indirectRangeM(ctx, unit);
  const d = distanceM(unit.position, target);
  if (d <= 0.8 * reach) return false;
  const step = Math.min(doctrine.boundM, d - 0.6 * reach, d - plan.front);
  if (step < doctrine.postToleranceM) return false;
  return stepToward(unit, target, step, d, "moveUp", plan, order);
}

/** A move `step` metres along the way to the target (`d` away), or, if that point cannot be reached, to the target itself. */
function stepToward(unit: UnitState, target: GeoPoint, step: number, d: number, reason: "advance" | "moveUp", plan: AttackPlan, order: Order): boolean {
  const about = plan.objective?.id ?? plan.enemy ?? undefined;
  const to = step < d ? interpolateGreatCircle(unit.position, target, step / d) : target;
  if (order(unit, [{ kind: "move", to }], reason, about)) return true;
  return step < d && reason === "advance" && order(unit, [{ kind: "move", to: target }], reason, about);
}

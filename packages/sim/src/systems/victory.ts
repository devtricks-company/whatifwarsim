import { distanceM } from "../core/geo";
import type { ObjectiveState, SideId, System, UnitState, WorldState } from "../core/types";
import { emit } from "../core/world";
import { isShip } from "../naval/status";
import { isFixed } from "../supply/levels";

/**
 * Objectives and the outcome. Runs last in the tick, once everything has
 * moved and fired.
 *
 * Control: a land unit that is not broken and has platforms left holds
 * ground (flights, ships and fixed installations do not, nor units aboard a
 * carrier). An objective passes to a side whose land units are inside it
 * while the other side has none there; with both sides inside it is
 * contested and stays with its holder; with neither, it stays too.
 *
 * Outcome (only with victory rules, and only once): the attacker wins once it
 * has controlled at least `needed` objectives for `holdFor` without a break;
 * otherwise the defender wins when the clock reaches `timeLimit`. The run can
 * go on afterwards, but the outcome stands.
 *
 * Events: `objectiveTaken` (with the `objective`, its `name`, the `side` that
 * took it and the side it was taken `from`), `objectiveContested` (when both
 * sides come to be inside it), and `outcome` (with the `winner`, the
 * `reason` and how many objectives the attacker `held`).
 */
export const victory: System = (world) => {
  const holders = world.units.filter(holdsGround);
  for (const o of world.objectives) updateControl(world, o, holders);
  decide(world);
};

/** Whether a unit can take and hold ground. */
export function holdsGround(u: UnitState): boolean {
  return !u.flight && !isShip(u) && !isFixed(u) && !u.broken && u.elements.some((e) => e.count > 0);
}

/** The sides with land units inside the objective. */
export function sidesInside(o: ObjectiveState, holders: readonly UnitState[]): Set<SideId> {
  const sides = new Set<SideId>();
  for (const u of holders) if (distanceM(u.position, o.position) <= o.radiusM) sides.add(u.side);
  return sides;
}

function updateControl(world: WorldState, o: ObjectiveState, holders: readonly UnitState[]): void {
  const inside = sidesInside(o, holders);
  const contested = inside.size === 2;
  if (contested && !o.contested) emit(world, "objectiveContested", { objective: o.id, name: o.name });
  o.contested = contested;
  if (inside.size !== 1) return;
  const side = [...inside][0]!;
  if (side === o.holder) return;
  emit(world, "objectiveTaken", { objective: o.id, name: o.name, side, from: o.holder });
  o.holder = side;
}

function decide(world: WorldState): void {
  const v = world.victory;
  if (!v || v.outcome) return;
  const held = world.objectives.filter((o) => o.holder === "attacker").length;
  if (held >= v.rules.needed) {
    v.holdingSince ??= world.time;
    if (world.time - v.holdingSince >= v.rules.holdFor) v.outcome = { winner: "attacker", time: world.time, reason: "held" };
  } else {
    v.holdingSince = null;
  }
  if (!v.outcome && world.time >= v.rules.timeLimit) v.outcome = { winner: "defender", time: world.time, reason: "timeLimit" };
  if (v.outcome) emit(world, "outcome", { winner: v.outcome.winner, reason: v.outcome.reason, held });
}

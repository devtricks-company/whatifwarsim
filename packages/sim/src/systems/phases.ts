import type { PhaseState, System, WorldState } from "../core/types";
import { cloneData, emit } from "../core/world";
import { applyCommand } from "../orders/commands";

/**
 * Each side's plan, phase by phase. Runs right after `arrivals`, so units
 * that join this tick can be given a phase's orders, and before the
 * computer reviews its units.
 *
 * - A phase is **armed** once its start condition is met: its time has come;
 *   the phase it follows has started (or ended); the attacker holds its
 *   objective. It **starts** `delay` seconds later (at once without one).
 * - When it starts, each of its units is given the phase's orders, replacing
 *   the ones it has, as the plan (a command with origin `{ by: "plan",
 *   phase }`, which a replay leaves out: the phase gives it again). A unit
 *   still to arrive gets them as its orders on arrival instead. Orders that
 *   do not fit any more (the unit is aboard a carrier, or gone) are rejected,
 *   as a player's would be.
 * - A phase **ends** once none of its units is still carrying out orders: each
 *   has run out of orders (whoever gave them), is aboard a carrier, is gone,
 *   or had the phase's orders rejected. A unit on patrol never runs out of
 *   orders, so a phase with a patrol in it does not end.
 *
 * Phases are looked at in the order given, so one that follows a phase
 * listed before it can start in the same tick.
 *
 * Events: `phaseStarted` and `phaseEnded` (with the `phase`, its `name` and its `side`).
 */
export const phases: System = (world, ctx) => {
  for (const phase of world.phases) {
    if (phase.startedAt !== null && phase.endedAt === null) {
      phase.pending = phase.pending.filter((id) => stillBusy(world, id));
      if (phase.pending.length === 0) end(world, phase);
    }
    if (phase.startedAt !== null) continue;
    if (phase.armedAt === null && armed(world, phase)) phase.armedAt = world.time;
    if (phase.armedAt === null || world.time < phase.armedAt + delayOf(phase)) continue;
    phase.startedAt = world.time;
    emit(world, "phaseStarted", { phase: phase.id, name: phase.name, side: phase.side });
    for (const task of phase.tasks) {
      const coming = world.reinforcements.find((r) => r.unit.id === task.unit);
      if (coming) {
        coming.orders = cloneData(task.orders);
        phase.pending.push(task.unit);
        continue;
      }
      if (applyCommand(world, ctx, { kind: "setOrders", unit: task.unit, orders: task.orders }, { by: "plan", phase: phase.id })) phase.pending.push(task.unit);
    }
    // Nothing to wait for: holding orders, or none given.
    phase.pending = phase.pending.filter((id) => stillBusy(world, id));
    if (phase.pending.length === 0) end(world, phase);
  }
};

function armed(world: WorldState, phase: PhaseState): boolean {
  const start = phase.start;
  switch (start.kind) {
    case "at":
      return world.time >= start.at;
    case "phase": {
      const other = world.phases.find((p) => p.id === start.phase);
      return other !== undefined && (start.when === "starts" ? other.startedAt !== null : other.endedAt !== null);
    }
    case "objectiveTaken":
      return world.objectives.some((o) => o.id === start.objective && o.holder === "attacker");
  }
}

function delayOf(phase: PhaseState): number {
  return phase.start.kind === "at" ? 0 : phase.start.delay;
}

/** Whether a unit is still carrying out orders: in play with orders left, or still to arrive. */
function stillBusy(world: WorldState, id: string): boolean {
  const unit = world.units.find((u) => u.id === id);
  if (unit) return unit.orders.length > 0;
  return world.reinforcements.some((r) => r.unit.id === id);
}

function end(world: WorldState, phase: PhaseState): void {
  phase.endedAt = world.time;
  emit(world, "phaseEnded", { phase: phase.id, name: phase.name, side: phase.side });
}

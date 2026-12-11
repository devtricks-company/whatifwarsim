import { roundsLeft } from "../air/status";
import type { SimContext, UnitState } from "../core/types";

/** Platforms still fighting. */
export function platformsAlive(unit: Pick<UnitState, "elements">): number {
  let n = 0;
  for (const e of unit.elements) n += e.count;
  return n;
}

/** Share of the unit's platforms still fighting, 0–1 (1 for a unit with no platforms). */
export function strength(unit: Pick<UnitState, "elements">): number {
  let alive = 0;
  let initial = 0;
  for (const e of unit.elements) {
    alive += e.count;
    initial += e.initial;
  }
  return initial > 0 ? alive / initial : 1;
}

/**
 * Longest range at which `unit` has a weapon with rounds left that can hurt
 * one of `target`'s remaining platforms, metres; 0 if none can. Mines do not
 * count: they are laid, not fired.
 */
export function attackRangeM(ctx: SimContext, unit: Pick<UnitState, "elements">, target: Pick<UnitState, "elements">): number {
  let best = 0;
  for (const e of unit.elements) {
    if (e.count <= 0) continue;
    for (const mount of e.weapons) {
      const w = ctx.weapons[mount.weapon];
      if (!w || w.mine || w.maxRangeM <= best || roundsLeft(mount) <= 0) continue;
      if (target.elements.some((t) => t.count > 0 && (w.pk[t.targetClass] ?? 0) > 0)) best = w.maxRangeM;
    }
  }
  return best;
}

import { reviewDefence } from "../ai/defence";
import { SIDES, type System } from "../core/types";

/**
 * The computer's turn: every `thinkSeconds`, each side it plays reviews its
 * units and gives them orders (see src/ai). Runs first in the tick, so its
 * orders are carried out in the same tick; it sees the contacts as the
 * sensors left them at the end of the previous one.
 */
export const ai: System = (world, ctx) => {
  const every = Math.max(1, Math.round(ctx.ai.thinkSeconds / world.tickSeconds));
  for (const side of SIDES) {
    const state = world.ai[side];
    if (!state || world.tick < state.nextThink) continue;
    state.nextThink = world.tick + every;
    reviewDefence(world, ctx, side, state);
  }
};

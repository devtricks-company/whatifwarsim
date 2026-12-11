import { reviewSide } from "../ai/review";
import { SIDES, type System } from "../core/types";

/**
 * The computer's turn: every `thinkSeconds` of its doctrine, each side it
 * plays reviews its units and gives them orders (see src/ai). Runs early in
 * the tick (after arrivals and the plan's phases), so its orders are carried
 * out in the same tick; it sees the contacts as the sensors left them at the
 * end of the previous one.
 */
export const ai: System = (world, ctx) => {
  for (const side of SIDES) {
    const state = world.ai[side];
    if (!state || world.tick < state.nextThink) continue;
    state.nextThink = world.tick + Math.max(1, Math.round(state.doctrine.thinkSeconds / world.tickSeconds));
    reviewSide(world, ctx, side, state);
  }
};

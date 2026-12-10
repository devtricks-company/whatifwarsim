import type { System } from "../core/types";
import { movement } from "./movement";

/**
 * Simulation systems, run in this order every tick:
 *
 * 1. movement        – land (terrain/road costs), sea (water cells), air (fuel, range, altitude band)
 * 2. sensors         – detection ranges vs signatures, line of sight, per-side fog of war
 * 3. engagement      – weapon range bands and kill probabilities by target class
 * 4. missiles        – missiles as flying entities that can be intercepted
 * 5. groundCombat    – combat-power ratio with terrain/fortification/supply modifiers
 * 6. logistics       – supply sources, consumption, out-of-supply penalties
 * 7. areaControl     – grid-cell control from uncontested presence
 * 8. victory         – objective checks
 *
 * Movement is terrain-aware for land units (milestone 2, slice 1); the rest arrive in milestones 2–3.
 * Each system is a `System` from ../core/types.
 */
export const SYSTEMS: readonly System[] = [movement];

export { movement };

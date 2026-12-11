import type { System } from "../core/types";
import { ai } from "./ai";
import { amphibious } from "./amphibious";
import { arrivals } from "./arrivals";
import { flight } from "./flight";
import { movement } from "./movement";
import { combat } from "./combat";
import { mines } from "./mines";
import { missiles } from "./missiles";
import { sensors } from "./sensors";
import { phases } from "./phases";
import { supply } from "./supply";
import { victory } from "./victory";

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
 * Milestone 2 so far: terrain-aware land movement (slice 1), sensors and fog of war (slice 2),
 * ground combat with direct and indirect fire (slice 3), flights: strikes, patrols and
 * air defence (slice 4; `flight` runs right after land movement), supply: counted
 * ammunition and fuel, supply units and depots (slice 5; `supply` runs last, after the shooting),
 * a computer opponent playing a basic defence (slice 6; `ai` runs first, so its orders apply at once).
 * Milestone 3 slice 1: ships sail on water routes in the `movement` system, see as far as the
 * horizon from their masts, fire with the naval model's shares and rearm at naval bases.
 * Slice 2: anti-ship missiles fly as salvos (`missiles`, right before `combat`, which
 * launches them) that SAMs and close-in weapons can shoot down on the way.
 * Slice 3: coastal missile batteries (land launchers fire only at a halt, and
 * the computer keeps them in place) and fast attack craft, both plain data.
 * Slice 4: naval mines (`mines`, right after `movement`): laid by ships, set
 * off by enemy ships under way, found by mine-hunting sonar or a strike,
 * avoided by routes once found, and cleared by mine countermeasures vessels.
 * Slice 5: amphibious landings (`amphibious`, right after `mines`): land units
 * embark on landing ships, which carry them out of play and put them ashore
 * at a beach, one unit after another; they share their ship's losses.
 * Milestone 4 slice 3: units that are not ready at H-hour hold until their
 * time, and reinforcements arrive later (`arrivals`, first of all, so the
 * computer and the movement see them in the tick they join).
 * Slice 4: objectives change hands as land units take them, and the run is
 * decided by holding them or holding out (`victory`, last of all).
 * Slice 5: each side's plan, phase by phase (`phases`, right after
 * arrivals), started at set times or on triggers.
 * The rest arrive in later slices.
 * Each system is a `System` from ../core/types.
 */
export const SYSTEMS: readonly System[] = [arrivals, phases, ai, movement, mines, amphibious, flight, sensors, missiles, combat, supply, victory];

export { ai, amphibious, arrivals, combat, flight, mines, missiles, movement, phases, sensors, supply, victory };
export { holdsGround, sidesInside } from "./victory";
export { secondsInBand, seesMissile } from "./missiles";
export { isMoving } from "./combat";
export { sightChance } from "./sensors";

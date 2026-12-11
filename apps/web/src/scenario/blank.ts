import { deriveTheater, MARGIN_KM } from "../editor/targetArea";
import { DEFAULT_DEMO_AREA, DEMO_SEED, demoSides } from "./demo";
import { DEFAULT_VICTORY, SCENARIO_FORMAT, type Scenario } from "./types";
import { defaultZones } from "./zones";

/**
 * A new, empty scenario: no target area yet (the default area, central
 * Crete, until one is drawn), sides with no country (the player attacks,
 * the computer defends), no forces, airbases, objectives or plans.
 */
export function blankScenario(): Scenario {
  return {
    format: SCENARIO_FORMAT,
    targetArea: null,
    marginKm: MARGIN_KM.default,
    sides: demoSides(),
    units: [],
    airbases: [],
    phases: [],
    objectives: [],
    victory: { ...DEFAULT_VICTORY },
    zones: defaultZones(DEFAULT_DEMO_AREA, deriveTheater(DEFAULT_DEMO_AREA, MARGIN_KM.default).theater),
    seed: DEMO_SEED,
    assumptions: [],
  };
}

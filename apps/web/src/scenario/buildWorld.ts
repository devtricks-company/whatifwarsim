import { applyCommand, createWorld, SIDES, type SimContext, type UnitSpec, type WorldState } from "@whatifsim/sim";
import { templateUnit, type UnitProfile } from "../run/simRules";
import type { Scenario, ScenarioUnit } from "./types";

/**
 * The world at H-hour for a scenario: every unit built from its template, the
 * computer given the sides it plays, then each unit's orders, in the order the
 * units are listed. An order the engine refuses is logged as a rejected
 * command, as when a player gives it.
 */
export function buildWorld(scenario: Pick<Scenario, "seed" | "sides" | "units">, ctx: SimContext, template: (id: string) => UnitProfile = templateUnit): WorldState {
  const world = createWorld({ seed: scenario.seed, units: scenario.units.map((u) => unitSpec(u, template)) });
  for (const side of SIDES) if (scenario.sides[side].controller === "computer") applyCommand(world, ctx, { kind: "setAi", side, enabled: true });
  for (const u of scenario.units) if (u.orders.length > 0) applyCommand(world, ctx, { kind: "setOrders", unit: u.id, orders: u.orders });
  return world;
}

/** What the engine needs to put a scenario unit into a world; a flight's base is where it stands. */
function unitSpec(u: ScenarioUnit, template: (id: string) => UnitProfile): UnitSpec {
  const { flight, ...profile } = template(u.template);
  const embarked = u.aboard.map((a) => {
    const { flight: _none, ...land } = template(a.template);
    return { id: a.id, side: u.side, name: a.name, position: u.position, ...land };
  });
  return { id: u.id, side: u.side, name: u.name, position: u.position, ...profile, flight: flight ? { ...flight, base: u.position } : null, embarked };
}

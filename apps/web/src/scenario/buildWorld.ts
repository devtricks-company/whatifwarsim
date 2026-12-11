import { applyCommand, createWorld, SIDES, type SimContext, type UnitSpec, type WorldState } from "@whatifsim/sim";
import { BASE_RULES, type RuleSet, type UnitProfile } from "../run/simRules";
import { victoryRules } from "./objectives";
import type { Scenario, ScenarioUnit } from "./types";

/**
 * The world at H-hour for a scenario: every unit built from its template
 * (those arriving later held back as reinforcements, with their orders), its
 * objectives and how the run is decided, both sides' phases, the computer given the sides it
 * plays (by their doctrines), then the orders of each unit in place at H-hour, in the order the
 * units are listed. An order the engine refuses is logged as a rejected
 * command, as when a player gives it. Units and doctrines come from `rules` (the scenario's, with
 * its assumptions: see `rulesFor`); `ctx` should carry the same rules' `sim`.
 */
export function buildWorld(
  scenario: Pick<Scenario, "seed" | "sides" | "units"> & Partial<Pick<Scenario, "objectives" | "victory" | "phases">>,
  ctx: SimContext,
  rules: Pick<RuleSet, "template" | "doctrine"> = BASE_RULES,
): WorldState {
  const template = rules.template;
  const inPlace = scenario.units.filter((u) => u.available.kind !== "arrives");
  const reinforcements = scenario.units.flatMap((u) =>
    u.available.kind === "arrives" ? [{ arrivesAt: u.available.at, unit: unitSpec(u, template), orders: u.orders }] : [],
  );
  const objectives = (scenario.objectives ?? []).map((o) => ({ id: o.id, name: o.name, position: o.position, radiusM: o.radiusKm * 1000 }));
  const victory = scenario.victory ? victoryRules(scenario.victory, objectives.length) : null;
  const phases = (scenario.phases ?? []).map((p) => ({ id: p.id, side: p.side, name: p.name, start: p.start, tasks: p.tasks }));
  const world = createWorld({ seed: scenario.seed, units: inPlace.map((u) => unitSpec(u, template)), reinforcements, objectives, victory, phases });
  for (const side of SIDES) {
    const setup = scenario.sides[side];
    if (setup.controller === "computer") applyCommand(world, ctx, { kind: "setAi", side, enabled: true, doctrine: rules.doctrine(side, setup.doctrine).model });
  }
  for (const u of inPlace) if (u.orders.length > 0) applyCommand(world, ctx, { kind: "setOrders", unit: u.id, orders: u.orders });
  return world;
}

/** What the engine needs to put a scenario unit into a world; a flight's base is where it stands (its airbase). */
function unitSpec(u: ScenarioUnit, template: (id: string) => UnitProfile): UnitSpec {
  const { flight, ...profile } = template(u.template);
  const embarked = u.aboard.map((a) => {
    const { flight: _none, ...land } = template(a.template);
    return { id: a.id, side: u.side, name: a.name, position: u.position, ...land };
  });
  return {
    id: u.id,
    side: u.side,
    name: u.name,
    position: u.position,
    ...profile,
    flight: flight ? { ...flight, base: u.position } : null,
    embarked,
    readyAt: u.available.kind === "ready" ? u.available.at : null,
  };
}

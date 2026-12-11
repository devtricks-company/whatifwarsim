import type { TheaterGrid } from "@whatifsim/geo";
import { fnv1a32, SIDES, step, SYSTEMS, type Outcome, type SideId } from "@whatifsim/sim";
import { startRecording, type RecordedPlatform } from "../report/record";
import { rulesFor } from "../assumptions/overrides";
import { buildWorld } from "../scenario/buildWorld";
import { victoryRules } from "../scenario/objectives";
import type { Scenario } from "../scenario/types";

/*
 * One run of a batch: the scenario played from H-hour to its outcome with one
 * seed, and what came of it. Plain functions, run in the batch workers (and
 * in the tests, in-thread).
 */

/**
 * How a side the player plays is played in a batch, with no one there to give it orders:
 * - "planThenComputer": its units follow the plan (opening orders and phases), and the computer
 *   gives orders to those that have none, by the side's doctrine, as when it is handed over in a run;
 * - "planOnly": its units follow the plan, and wait where they are once they have no orders left.
 */
export type PlayerSides = "planThenComputer" | "planOnly";

/** The seed of run `index` of a batch: the scenario's own for the first run, then one drawn from it for each of the others. */
export function batchSeed(base: number, index: number): number {
  return index === 0 ? base >>> 0 : fnv1a32(`${base >>> 0}:${index}`);
}

/** The scenario as a batch plays it: with "planThenComputer", a side the player plays is handed to the computer from H-hour. */
export function batchScenario(scenario: Scenario, players: PlayerSides): Scenario {
  if (players === "planOnly") return scenario;
  const sides = { ...scenario.sides };
  for (const side of SIDES) if (sides[side].controller === "player") sides[side] = { ...sides[side], controller: "computer" };
  return { ...scenario, sides };
}

/** Whether a scenario can be played to an outcome: it needs objectives (without them no side wins). */
export function decides(scenario: Pick<Scenario, "victory" | "objectives">): boolean {
  return victoryRules(scenario.victory, scenario.objectives.length) !== null;
}

/** What one run of a batch came to. */
export interface RunSummary {
  /** Its place in the batch, from 0. */
  index: number;
  seed: number;
  outcome: Outcome;
  /** Objectives the attacker held at the end. */
  held: number;
  /** Platforms each side had in the theater by the end (aboard and arrived included), and lost, by platform id. */
  brought: Record<SideId, Record<string, number>>;
  lost: Record<SideId, Record<string, number>>;
  /** Names and domains of the platforms named in `brought` and `lost`. */
  platforms: Record<string, RecordedPlatform>;
}

/** Play the scenario from H-hour to its outcome with `seed`. Throws for a scenario that is never decided (no objectives). */
export function runOnce(scenario: Scenario, grid: TheaterGrid | null, index: number, seed: number): RunSummary {
  const victory = victoryRules(scenario.victory, scenario.objectives.length);
  if (!victory) throw new Error("This scenario has no objectives, so no run of it is ever decided.");
  // The scenario's own rules: the data's, with its assumptions changed.
  const rules = rulesFor(scenario.assumptions);
  const ctx = { grid, ...rules.sim };
  const world = buildWorld({ ...scenario, seed }, ctx, rules);
  const recorder = startRecording(world);
  // The defender wins at the time limit: no run lasts longer (a tick or two to spare).
  const maxTicks = Math.ceil(victory.timeLimit / world.tickSeconds) + 2;
  while (!world.victory?.outcome) {
    if (world.tick > maxTicks) throw new Error(`Run ${index + 1} went past the time limit without an outcome.`);
    step(world, SYSTEMS, ctx);
    recorder.observe(world);
  }
  const { brought, lost, platforms, objectives } = recorder.record;
  return {
    index,
    seed,
    outcome: world.victory!.outcome!,
    held: objectives.filter((o) => o.spans.at(-1)?.holder === "attacker").length,
    brought,
    lost,
    platforms,
  };
}

import type { TheaterGrid } from "@whatifsim/geo";
import { SIDES, type SideId, type VictoryRules } from "@whatifsim/sim";
import { useMemo } from "react";
import { create } from "zustand";
import { batchScenario, batchSeed, type PlayerSides, type RunSummary } from "../odds/batch";
import { poolSize, workerRunner, type BatchRunner, type RunnerFactory } from "../odds/runners";
import { victoryRules } from "../scenario/objectives";
import type { Scenario, SideSetup } from "../scenario/types";
import { stableStringify, useLibraryStore } from "./libraryStore";
import { currentGrid, scenarioOf, useScenario, useScenarioStore } from "./scenarioStore";

/*
 * The odds: the scenario as it is in the Editor and Planner, played to its
 * outcome many times over, each run with its own seed, on a pool of batch
 * workers; and what came of each run.
 */

/** How many runs a batch can be. */
export const RUN_COUNTS = [20, 50, 100, 200, 500] as const;
export const DEFAULT_RUN_COUNT = 100;

export const NO_OBJECTIVES = "The scenario has no objectives, so no run of it is ever decided. Add objectives in the Editor first.";

export type OddsStatus = "idle" | "running" | "done" | "stopped" | "error";

/** What a batch played, as it was when it started. */
export interface OddsBasis {
  /** The scenario as the batch played it, as stable text: to tell when the scenario (or how its sides are played) has changed since. */
  key: string;
  grid: TheaterGrid | null;
  /** The scenario's name. */
  title: string;
  sides: Record<SideId, SideSetup>;
  victory: VictoryRules;
  players: PlayerSides;
  /** The sides the player plays (the setting above applies to them). */
  played: SideId[];
  /** The scenario as it was when these runs started (before the player's sides were handed over): to say what differs between two batches. */
  scenario: Scenario;
}

/** A batch kept to compare the next ones with. */
export interface KeptOdds {
  basis: OddsBasis;
  runs: RunSummary[];
}

interface OddsState {
  /** How many runs the next batch is. */
  runCount: number;
  /** How the next batch plays the sides the player plays. */
  players: PlayerSides;
  status: OddsStatus;
  /** Runs the latest batch asked for. */
  total: number;
  /** Their summaries so far, in the order they came back. */
  runs: RunSummary[];
  basis: OddsBasis | null;
  error: string | null;
  /** Date.now() when the latest batch started, and when it finished or was stopped. */
  startedAt: number | null;
  finishedAt: number | null;
  setRunCount: (n: number) => void;
  setPlayers: (players: PlayerSides) => void;
  /** Play the scenario as it is now, `runCount` times; replaces the latest batch. */
  start: () => void;
  /** Stop the batch: the runs back so far stay. */
  stop: () => void;
  /** The batch kept for comparison: the latest batch is compared with it. */
  kept: KeptOdds | null;
  /** Keep the latest batch (finished or stopped, with runs) for comparison, in place of any kept before. */
  keep: () => void;
  dropKept: () => void;
}

let factory: RunnerFactory = workerRunner;
let size: () => number = poolSize;
let runners: BatchRunner[] = [];
/** Counts batches: results from an earlier batch (stopped or replaced) are dropped. */
let batchId = 0;

/** For tests: play batches on other runners, `pool` of them at a time. */
export function setBatchRunners(next: RunnerFactory, pool: number): void {
  factory = next;
  size = () => pool;
}

function stopRunners(): void {
  for (const r of runners) r.terminate();
  runners = [];
  batchId++;
}

/** The text the odds keep of a scenario as a batch plays it. */
export function oddsKey(scenario: Scenario, players: PlayerSides): string {
  return stableStringify(batchScenario(scenario, players));
}

export const useOddsStore = create<OddsState>()((set, get) => ({
  runCount: DEFAULT_RUN_COUNT,
  players: "planThenComputer",
  status: "idle",
  total: 0,
  runs: [],
  basis: null,
  error: null,
  startedAt: null,
  finishedAt: null,
  kept: null,
  setRunCount: (runCount) => set({ runCount }),
  setPlayers: (players) => set({ players }),
  keep: () => {
    const { basis, runs, status } = get();
    if (basis && runs.length > 0 && (status === "done" || status === "stopped")) set({ kept: { basis, runs } });
  },
  dropKept: () => set({ kept: null }),

  start: () => {
    const { players, runCount: total } = get();
    const editing = useScenarioStore.getState();
    const scenario = scenarioOf(editing);
    const victory = victoryRules(scenario.victory, scenario.objectives.length);
    if (!victory) {
      set({ error: NO_OBJECTIVES });
      return;
    }
    stopRunners();
    const batch = batchId;
    const grid = currentGrid(editing);
    const played = batchScenario(scenario, players);
    set({
      status: "running",
      total,
      runs: [],
      error: null,
      startedAt: Date.now(),
      finishedAt: null,
      basis: {
        key: oddsKey(scenario, players),
        grid,
        title: useLibraryStore.getState().current.name.trim(),
        sides: scenario.sides,
        victory,
        players,
        played: SIDES.filter((side) => scenario.sides[side].controller === "player"),
        scenario,
      },
    });
    let next = 0;
    const dispatch = (runner: BatchRunner) => {
      if (next >= total) return;
      const index = next++;
      runner.run(index, batchSeed(scenario.seed, index));
    };
    for (let i = 0; i < Math.min(size(), total); i++) {
      const runner: BatchRunner = factory(played, grid, {
        result: (summary) => {
          if (batch !== batchId) return;
          const runs = [...get().runs, summary];
          if (runs.length < total) {
            set({ runs });
            dispatch(runner);
            return;
          }
          stopRunners();
          set({ runs, status: "done", finishedAt: Date.now() });
        },
        error: (index, message) => {
          if (batch !== batchId) return;
          stopRunners();
          set({ status: "error", finishedAt: Date.now(), error: index >= 0 ? `Run ${index + 1} failed: ${message}` : message });
        },
      });
      runners.push(runner);
      dispatch(runner);
    }
  },

  stop: () => {
    if (get().status !== "running") return;
    stopRunners();
    set({ status: get().runs.length > 0 ? "stopped" : "idle", finishedAt: Date.now() });
  },
}));

/** True when the latest batch's scenario (or its grid, or how it played the player's sides) is no longer the one being edited. */
export function useOddsStale(): boolean {
  const basis = useOddsStore((s) => s.basis);
  const scenario = useScenario();
  const grid = useScenarioStore(currentGrid);
  return useMemo(() => basis !== null && (grid !== basis.grid || oddsKey(scenario, basis.players) !== basis.key), [basis, scenario, grid]);
}

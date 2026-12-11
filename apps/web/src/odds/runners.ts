import type { TheaterGrid } from "@whatifsim/geo";
import type { Scenario } from "../scenario/types";
import type { BatchToUi, UiToBatch } from "../workers/batchProtocol";
import { runOnce, type RunSummary } from "./batch";

/** What a runner reports: each run's summary, or that a run (index; -1: the runner itself) failed. */
export interface RunnerEvents {
  result: (summary: RunSummary) => void;
  error: (index: number, message: string) => void;
}

/** Plays runs of one scenario, one at a time, as it is asked to. */
export interface BatchRunner {
  run: (index: number, seed: number) => void;
  /** Stop at once: no more results come. */
  terminate: () => void;
}

/** Makes a runner for a scenario (as the batch plays it) on a grid. */
export type RunnerFactory = (scenario: Scenario, grid: TheaterGrid | null, events: RunnerEvents) => BatchRunner;

/** A runner that is a batch worker (workers/batch.worker.ts). */
export const workerRunner: RunnerFactory = (scenario, grid, events) => {
  const worker = new Worker(new URL("../workers/batch.worker.ts", import.meta.url), { type: "module", name: "batch" });
  const send = (msg: UiToBatch) => worker.postMessage(msg);
  worker.onmessage = (event: MessageEvent<BatchToUi>) => {
    const msg = event.data;
    if (msg.type === "result") events.result(msg.summary);
    else events.error(msg.index, msg.message);
  };
  worker.onerror = (event) => {
    event.preventDefault();
    events.error(-1, event.message || "A batch worker failed to start.");
  };
  send({ type: "init", scenario, grid });
  return { run: (index, seed) => send({ type: "run", index, seed }), terminate: () => worker.terminate() };
};

/** A runner in this thread, each run after the current task: for tests, and where workers are not available. */
export const inlineRunner: RunnerFactory = (scenario, grid, events) => {
  let stopped = false;
  return {
    run(index, seed) {
      setTimeout(() => {
        if (stopped) return;
        let summary: RunSummary;
        try {
          summary = runOnce(scenario, grid, index, seed);
        } catch (e) {
          events.error(index, e instanceof Error ? e.message : String(e));
          return;
        }
        events.result(summary);
      }, 0);
    },
    terminate: () => {
      stopped = true;
    },
  };
};

/** How many runners to play a batch on: one per processor core but one (left for the page), at most 8. */
export function poolSize(): number {
  const cores = typeof navigator !== "undefined" && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 4;
  return Math.max(1, Math.min(8, cores - 1));
}

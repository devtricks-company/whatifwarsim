import type { TheaterGrid } from "@whatifsim/geo";
import type { RunSummary } from "../odds/batch";
import type { Scenario } from "../scenario/types";

/** Messages from the UI to a batch worker: the scenario once (as the batch plays it, see `batchScenario`), then runs one at a time. */
export type UiToBatch = { type: "init"; scenario: Scenario; grid: TheaterGrid | null } | { type: "run"; index: number; seed: number };

/** Messages from a batch worker to the UI: each run's summary, or why it failed. */
export type BatchToUi = { type: "result"; summary: RunSummary } | { type: "error"; index: number; message: string };

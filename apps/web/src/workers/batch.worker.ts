import type { TheaterGrid } from "@whatifsim/geo";
import { runOnce } from "../odds/batch";
import type { Scenario } from "../scenario/types";
import type { BatchToUi, UiToBatch } from "./batchProtocol";

/*
 * One of the batch pool's workers: plays the scenario it was given to its
 * outcome, once per run asked for, each with its own seed, and sends back
 * what came of it. Runs are independent: the same seed gives the same
 * result whichever worker plays it.
 */

const scope = self as unknown as {
  postMessage(message: BatchToUi): void;
  onmessage: ((event: MessageEvent<UiToBatch>) => void) | null;
};
let scenario: Scenario | null = null;
let grid: TheaterGrid | null = null;

function post(msg: BatchToUi): void {
  scope.postMessage(msg);
}

scope.onmessage = (event: MessageEvent<UiToBatch>) => {
  const msg = event.data;
  if (msg.type === "init") {
    scenario = msg.scenario;
    grid = msg.grid;
    return;
  }
  if (!scenario) {
    post({ type: "error", index: msg.index, message: "The batch worker was given a run before its scenario." });
    return;
  }
  try {
    post({ type: "result", summary: runOnce(scenario, grid, msg.index, msg.seed) });
  } catch (e) {
    post({ type: "error", index: msg.index, message: e instanceof Error ? e.message : String(e) });
  }
};

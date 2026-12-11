import type { TheaterGrid } from "@whatifsim/geo";
import type { Command, WorldState } from "@whatifsim/sim";
import { useRunStore, type RunStart } from "../state/runStore";
import type { SimToUi, UiToSim } from "../workers/protocol";
import { BASE_RULES } from "./simRules";

let worker: Worker | null = null;
let nextRunId = 1;

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("../workers/sim.worker.ts", import.meta.url), { type: "module", name: "sim" });
    worker.onmessage = (event: MessageEvent<SimToUi>) => {
      const msg = event.data;
      if (msg.type === "snapshot") useRunStore.getState().receiveSnapshot(msg.snapshot);
      else if (msg.type === "report") useRunStore.getState().receiveReport(msg.runId, msg.record);
      else useRunStore.getState().setError(msg.message);
    };
    worker.onerror = (event) => {
      useRunStore.getState().setError(event.message || "The simulation worker failed to start.");
    };
  }
  return worker;
}

function send(msg: UiToSim): void {
  getWorker().postMessage(msg);
}

/** UI-side handle on the live-play simulation worker. */
export const simClient = {
  /**
   * Load a new world (replacing any current run) and show it paused at H-hour. `start` says what it was built with:
   * the rules (the scenario's, with its assumptions), and the sides, airbases and title that label it.
   */
  start(world: WorldState, theater: TheaterGrid | null, start: RunStart): void {
    const runId = nextRunId++;
    useRunStore.getState().beginRun(runId, theater, start);
    send({ type: "init", runId, world, speed: useRunStore.getState().speed, theater, rules: (start.rules ?? BASE_RULES).sim });
  },
  play: () => send({ type: "play" }),
  pause: () => send({ type: "pause" }),
  stepOnce: () => send({ type: "stepOnce" }),
  setSpeed(speed: number): void {
    useRunStore.getState().setSpeed(speed);
    send({ type: "setSpeed", speed });
  },
  /** Ask for the run's record so far; it arrives in the run store (`report`). */
  requestReport: () => {
    if (worker) send({ type: "report" });
  },
  /** Give orders; they take effect before the next tick, playing or paused. */
  command(command: Command): void {
    send({ type: "command", command });
  },
};

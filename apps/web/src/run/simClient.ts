import type { TheaterGrid } from "@whatifsim/geo";
import type { WorldState } from "@whatifsim/sim";
import { useRunStore } from "../state/runStore";
import type { SimToUi, UiToSim } from "../workers/protocol";

let worker: Worker | null = null;
let nextRunId = 1;

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("../workers/sim.worker.ts", import.meta.url), { type: "module", name: "sim" });
    worker.onmessage = (event: MessageEvent<SimToUi>) => {
      const msg = event.data;
      if (msg.type === "snapshot") useRunStore.getState().receiveSnapshot(msg.snapshot);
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
  /** Load a new world (replacing any current run) and show it paused at H-hour. */
  start(world: WorldState, theater: TheaterGrid | null = null): void {
    const runId = nextRunId++;
    useRunStore.getState().beginRun(runId);
    send({ type: "init", runId, world, speed: useRunStore.getState().speed, theater });
  },
  play: () => send({ type: "play" }),
  pause: () => send({ type: "pause" }),
  stepOnce: () => send({ type: "stepOnce" }),
  setSpeed(speed: number): void {
    useRunStore.getState().setSpeed(speed);
    send({ type: "setSpeed", speed });
  },
};

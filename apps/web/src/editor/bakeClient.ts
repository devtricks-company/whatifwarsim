import type { BBox, GridPlan } from "@whatifsim/geo";
import { useScenarioStore } from "../state/scenarioStore";
import type { BakeToUi, UiToBake } from "../workers/bakeProtocol";

let worker: Worker | null = null;
let nextJobId = 1;
let currentJob: number | null = null;

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("../workers/bake.worker.ts", import.meta.url), { type: "module", name: "bake" });
    worker.onmessage = (event: MessageEvent<BakeToUi>) => {
      const msg = event.data;
      if (msg.jobId !== currentJob) return;
      const store = useScenarioStore.getState();
      if (msg.type === "progress") {
        store.bakeProgressed(msg.progress);
        return;
      }
      currentJob = null;
      if (msg.type === "done") store.bakeFinished(msg.grid);
      else if (msg.cancelled) store.bakeCancelled();
      else store.bakeFailed(msg.message);
    };
    worker.onerror = (event) => {
      currentJob = null;
      useScenarioStore.getState().bakeFailed(event.message || "The terrain worker failed to start.");
    };
  }
  return worker;
}

function send(msg: UiToBake): void {
  getWorker().postMessage(msg);
}

/** UI-side handle on the theater baking worker. One bake at a time; a new one replaces the old. */
export const bakeClient = {
  bake(bbox: BBox, plan: GridPlan): void {
    if (currentJob !== null) send({ type: "cancel", jobId: currentJob });
    const jobId = nextJobId++;
    currentJob = jobId;
    useScenarioStore.getState().bakeStarted();
    send({ type: "bake", jobId, bbox, plan });
  },
  cancel(): void {
    if (currentJob === null) return;
    send({ type: "cancel", jobId: currentJob });
    currentJob = null;
    useScenarioStore.getState().bakeCancelled();
  },
};

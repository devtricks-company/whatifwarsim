import type { SimEvent } from "@whatifsim/sim";
import { create } from "zustand";
import { DEFAULT_SPEED, type SimSnapshot } from "../workers/protocol";

/** Most events kept for the on-screen log. */
const LOG_LIMIT = 200;

interface RunState {
  /** Id of the current run; snapshots from older runs are ignored. */
  runId: number | null;
  snapshot: SimSnapshot | null;
  /** `performance.now()` when `snapshot` arrived, for interpolation. */
  receivedAt: number;
  /** Recent events, oldest first. */
  log: SimEvent[];
  /** Speed chosen in the UI. */
  speed: number;
  error: string | null;
  beginRun: (runId: number) => void;
  receiveSnapshot: (snapshot: SimSnapshot) => void;
  setSpeed: (speed: number) => void;
  setError: (message: string) => void;
}

export const useRunStore = create<RunState>()((set, get) => ({
  runId: null,
  snapshot: null,
  receivedAt: 0,
  log: [],
  speed: DEFAULT_SPEED,
  error: null,
  beginRun: (runId) => set({ runId, snapshot: null, log: [], error: null }),
  receiveSnapshot: (snapshot) => {
    if (snapshot.runId !== get().runId) return;
    const log = snapshot.newEvents.length ? [...get().log, ...snapshot.newEvents].slice(-LOG_LIMIT) : get().log;
    set({ snapshot, receivedAt: performance.now(), log });
  },
  setSpeed: (speed) => set({ speed }),
  setError: (error) => set({ error }),
}));

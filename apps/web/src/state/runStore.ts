import type { TheaterGrid } from "@whatifsim/geo";
import type { GeoPoint, SideId, SimEvent } from "@whatifsim/sim";
import { create } from "zustand";
import { DEFAULT_SPEED, type SimSnapshot, type UnitView } from "../workers/protocol";

/**
 * Whose eyes the globe and log show: everything (spectator), or only what one
 * side knows: its own units and the enemy units it has spotted (fog of war).
 */
export type ViewMode = "all" | SideId;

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
  /** Route of every current order, by order id. Snapshots carry only new routes; this keeps them all. */
  paths: Record<string, GeoPoint[]>;
  /** Baked grid the run uses, or null when units move in straight lines. */
  theater: TheaterGrid | null;
  /** Unit whose orders are being shown and edited. */
  selectedUnitId: string | null;
  /** Feedback on the last attempt to give an order (e.g. a point outside the theater). */
  notice: string | null;
  /** Speed chosen in the UI. */
  speed: number;
  /** Kept across runs. */
  view: ViewMode;
  error: string | null;
  beginRun: (runId: number, theater: TheaterGrid | null) => void;
  receiveSnapshot: (snapshot: SimSnapshot) => void;
  selectUnit: (id: string | null) => void;
  setNotice: (notice: string | null) => void;
  setSpeed: (speed: number) => void;
  setView: (view: ViewMode) => void;
  setError: (message: string) => void;
}

export const useRunStore = create<RunState>()((set, get) => ({
  runId: null,
  snapshot: null,
  receivedAt: 0,
  log: [],
  paths: {},
  theater: null,
  selectedUnitId: null,
  notice: null,
  speed: DEFAULT_SPEED,
  view: "all",
  error: null,
  beginRun: (runId, theater) => set({ runId, theater, snapshot: null, log: [], paths: {}, selectedUnitId: null, notice: null, error: null }),
  receiveSnapshot: (snapshot) => {
    if (snapshot.runId !== get().runId) return;
    const log = snapshot.newEvents.length ? [...get().log, ...snapshot.newEvents].slice(-LOG_LIMIT) : get().log;
    set({ snapshot, receivedAt: performance.now(), log, paths: mergePaths(get().paths, snapshot) });
  },
  selectUnit: (selectedUnitId) => set({ selectedUnitId, notice: null }),
  setNotice: (notice) => set({ notice }),
  setSpeed: (speed) => set({ speed }),
  setView: (view) => {
    const { snapshot, selectedUnitId } = get();
    // An enemy unit cannot stay selected in a side's view: its orders are not that side's to see.
    const selected = snapshot?.units.find((u) => u.id === selectedUnitId);
    set({ view, ...(selected && view !== "all" && selected.side !== view ? { selectedUnitId: null } : {}) });
  },
  setError: (error) => set({ error }),
}));

/**
 * Routes of the orders in `snapshot`: new ones from the snapshot, the rest kept
 * from before; routes of finished or replaced orders are dropped. Returns
 * `previous` itself when nothing changed.
 */
export function mergePaths(
  previous: Record<string, GeoPoint[]>,
  snapshot: { units: readonly Pick<UnitView, "orders">[]; paths: SimSnapshot["paths"] },
): Record<string, GeoPoint[]> {
  const next: Record<string, GeoPoint[]> = {};
  let changed = false;
  let count = 0;
  for (const u of snapshot.units) {
    for (const o of u.orders) {
      const path = snapshot.paths[o.id] ?? previous[o.id];
      if (!path) continue;
      next[o.id] = path;
      count++;
      if (path !== previous[o.id]) changed = true;
    }
  }
  return changed || count !== Object.keys(previous).length ? next : previous;
}

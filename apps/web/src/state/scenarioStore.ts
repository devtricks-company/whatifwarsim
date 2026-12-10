import { summarizeGrid, type BakeProgress, type BBox, type GridSummary, type TheaterGrid } from "@whatifsim/geo";
import { create } from "zustand";
import { deriveTheater, MARGIN_KM, type TheaterInfo } from "../editor/targetArea";

export type BakeStatus = { status: "idle" } | { status: "baking"; progress: BakeProgress | null } | { status: "error"; message: string };

interface ScenarioState {
  /** The area where the operation happens. */
  targetArea: BBox | null;
  /** Margin around the target area that makes up the theater, km. */
  marginKm: number;
  /** Theater derived from targetArea + marginKm (kept in state so selectors stay stable). */
  theater: TheaterInfo | null;
  /** True while the user is drawing a target area on the globe. */
  drawing: boolean;
  /** Box being dragged right now (drawn live on the globe). */
  draftArea: BBox | null;
  /** Last drawing problem to show the user. */
  drawError: string | null;

  bake: BakeStatus;
  /** Last baked grid. It may be stale: compare its bbox with the current theater (`isGridCurrent`). */
  grid: TheaterGrid | null;
  gridSummary: GridSummary | null;
  /** Show the baked grid as an overlay on the globe. */
  showGrid: boolean;

  startDrawing: () => void;
  cancelDrawing: () => void;
  setDraftArea: (bbox: BBox | null) => void;
  finishDrawing: (result: { bbox: BBox } | { error: string }) => void;
  setMarginKm: (km: number) => void;

  bakeStarted: () => void;
  bakeProgressed: (progress: BakeProgress) => void;
  bakeFinished: (grid: TheaterGrid) => void;
  bakeFailed: (message: string) => void;
  bakeCancelled: () => void;
  setShowGrid: (show: boolean) => void;
}

export const useScenarioStore = create<ScenarioState>()((set, get) => ({
  targetArea: null,
  marginKm: MARGIN_KM.default,
  theater: null,
  drawing: false,
  draftArea: null,
  drawError: null,
  bake: { status: "idle" },
  grid: null,
  gridSummary: null,
  showGrid: true,

  startDrawing: () => set({ drawing: true, draftArea: null, drawError: null }),
  cancelDrawing: () => set({ drawing: false, draftArea: null }),
  setDraftArea: (draftArea) => set({ draftArea }),
  finishDrawing: (result) => {
    if ("error" in result) {
      set({ drawing: false, draftArea: null, drawError: result.error });
      return;
    }
    set({
      drawing: false,
      draftArea: null,
      drawError: null,
      targetArea: result.bbox,
      theater: deriveTheater(result.bbox, get().marginKm),
    });
  },
  // A drawing error describes the last drag only: any later editor action clears it.
  setMarginKm: (marginKm) => {
    const { targetArea } = get();
    set({ marginKm, theater: targetArea ? deriveTheater(targetArea, marginKm) : null, drawError: null });
  },

  bakeStarted: () => set({ bake: { status: "baking", progress: null }, drawError: null }),
  bakeProgressed: (progress) => set({ bake: { status: "baking", progress } }),
  bakeFinished: (grid) => set({ bake: { status: "idle" }, grid, gridSummary: summarizeGrid(grid) }),
  bakeFailed: (message) => set({ bake: { status: "error", message } }),
  bakeCancelled: () => set({ bake: { status: "idle" } }),
  setShowGrid: (showGrid) => set({ showGrid }),
}));

/** The baked grid, if it matches the current theater. */
export function currentGrid(s: Pick<ScenarioState, "grid" | "theater">): TheaterGrid | null {
  return s.grid && s.theater && sameBBox(s.grid.bbox, s.theater.theater) ? s.grid : null;
}

function sameBBox(a: BBox, b: BBox): boolean {
  return a.west === b.west && a.south === b.south && a.east === b.east && a.north === b.north;
}

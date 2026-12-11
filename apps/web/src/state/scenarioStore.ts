import { summarizeGrid, type BakeProgress, type BBox, type GridSummary, type TheaterGrid } from "@whatifsim/geo";
import type { SideId } from "@whatifsim/sim";
import { create } from "zustand";
import { deriveTheater, MARGIN_KM, type TheaterInfo } from "../editor/targetArea";
import { DEFAULT_DEMO_AREA, DEMO_SEED, demoForces, demoSides } from "../scenario/demo";
import { SCENARIO_FORMAT, type Controller, type Scenario, type ScenarioUnit, type SideSetup } from "../scenario/types";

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

  /** Who fights on each side, and who gives its orders from H-hour. */
  sides: Record<SideId, SideSetup>;
  /**
   * Both sides' forces at H-hour. Until forces can be chosen, these are the
   * demo forces, placed again whenever the target area or the baked terrain
   * changes (`placeForces`).
   */
  units: ScenarioUnit[];
  /** Seed of the run's random numbers. */
  seed: number;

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

  /** The country fighting on a side; null for none. */
  setSideCountry: (side: SideId, country: string | null) => void;
  setSideController: (side: SideId, controller: Controller) => void;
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
  sides: demoSides(),
  units: placeForces({ targetArea: null, grid: null, theater: null }),
  seed: DEMO_SEED,

  startDrawing: () => set({ drawing: true, draftArea: null, drawError: null }),
  cancelDrawing: () => set({ drawing: false, draftArea: null }),
  setDraftArea: (draftArea) => set({ draftArea }),
  finishDrawing: (result) => {
    if ("error" in result) {
      set({ drawing: false, draftArea: null, drawError: result.error });
      return;
    }
    const placed = { targetArea: result.bbox, theater: deriveTheater(result.bbox, get().marginKm) };
    set({ drawing: false, draftArea: null, drawError: null, ...placed, units: placeForces({ ...placed, grid: get().grid }) });
  },
  // A drawing error describes the last drag only: any later editor action clears it.
  setMarginKm: (marginKm) => {
    const { targetArea, grid } = get();
    const theater = targetArea ? deriveTheater(targetArea, marginKm) : null;
    set({ marginKm, theater, drawError: null, units: placeForces({ targetArea, theater, grid }) });
  },

  bakeStarted: () => set({ bake: { status: "baking", progress: null }, drawError: null }),
  bakeProgressed: (progress) => set({ bake: { status: "baking", progress } }),
  bakeFinished: (grid) => set({ bake: { status: "idle" }, grid, gridSummary: summarizeGrid(grid), units: placeForces({ ...get(), grid }) }),
  bakeFailed: (message) => set({ bake: { status: "error", message } }),
  bakeCancelled: () => set({ bake: { status: "idle" } }),
  setShowGrid: (showGrid) => set({ showGrid }),

  setSideCountry: (side, country) => set((s) => ({ sides: { ...s.sides, [side]: { ...s.sides[side], country } } })),
  setSideController: (side, controller) => set((s) => ({ sides: { ...s.sides, [side]: { ...s.sides[side], controller } } })),
}));

/** The scenario being edited, as plain data. */
export function scenarioOf(s: Pick<ScenarioState, "targetArea" | "marginKm" | "sides" | "units" | "seed">): Scenario {
  return { format: SCENARIO_FORMAT, targetArea: s.targetArea, marginKm: s.marginKm, sides: s.sides, units: s.units, seed: s.seed };
}

/** The demo forces, in the target area (central Crete before one is drawn) and on the baked grid if it is current. */
function placeForces(s: Pick<ScenarioState, "targetArea" | "grid" | "theater">): ScenarioUnit[] {
  return demoForces(s.targetArea ?? DEFAULT_DEMO_AREA, currentGrid(s));
}

/** The baked grid, if it matches the current theater. */
export function currentGrid(s: Pick<ScenarioState, "grid" | "theater">): TheaterGrid | null {
  return s.grid && s.theater && sameBBox(s.grid.bbox, s.theater.theater) ? s.grid : null;
}

function sameBBox(a: BBox, b: BBox): boolean {
  return a.west === b.west && a.south === b.south && a.east === b.east && a.north === b.north;
}

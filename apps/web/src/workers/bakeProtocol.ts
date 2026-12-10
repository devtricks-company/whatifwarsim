import type { BakeProgress, BBox, GridPlan, TheaterGrid } from "@whatifsim/geo";

/** Messages from the UI to the bake worker. */
export type UiToBake = { type: "bake"; jobId: number; bbox: BBox; plan: GridPlan } | { type: "cancel"; jobId: number };

/** Messages from the bake worker to the UI. */
export type BakeToUi =
  | { type: "progress"; jobId: number; progress: BakeProgress }
  | { type: "done"; jobId: number; grid: TheaterGrid }
  | { type: "error"; jobId: number; message: string; cancelled: boolean };

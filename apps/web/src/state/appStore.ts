import { create } from "zustand";

export type Stage = "library" | "editor" | "planner" | "run" | "report";

export interface StageInfo {
  id: Stage;
  label: string;
  /** What the stage is for (the tab's tooltip). */
  description: string;
}

export const STAGES: readonly StageInfo[] = [
  {
    id: "library",
    label: "Library",
    description: "Save, open, import and export scenarios.",
  },
  {
    id: "editor",
    label: "Editor",
    description:
      "Draw the target area on the globe, adjust the theater, choose attacker and defender, allocate forces with arrival times, and set objectives.",
  },
  {
    id: "planner",
    label: "Planner",
    description:
      "Give each side's units their opening orders, then phases that start at a set time or when something happens, each with new orders for some of its units.",
  },
  {
    id: "run",
    label: "Run",
    description: "Watch the operation play out at sped-up time. Pause at any moment to change orders. Own-side view or spectator view.",
  },
  {
    id: "report",
    label: "Report",
    description:
      "After-action report of the latest run (who held each objective and when, losses over time and by type, the key events), the odds across many runs, and the assumptions the runs rest on.",
  },
];

export interface CursorPosition {
  lon: number;
  lat: number;
}

/** What the Report stage shows: the latest run, the odds across many runs, or the numbers the runs rest on. */
export type ReportView = "run" | "odds" | "assumptions";

interface AppState {
  stage: Stage;
  setStage: (stage: Stage) => void;
  reportView: ReportView;
  setReportView: (view: ReportView) => void;
  cursor: CursorPosition | null;
  setCursor: (cursor: CursorPosition | null) => void;
  /** Country borders and place names drawn over the satellite map (see globe/PlaceNamesLayer.tsx). */
  showPlaceNames: boolean;
  setShowPlaceNames: (show: boolean) => void;
}

export const useAppStore = create<AppState>()((set) => ({
  stage: "editor",
  setStage: (stage) => set({ stage }),
  reportView: "run",
  setReportView: (reportView) => set({ reportView }),
  cursor: null,
  setCursor: (cursor) => set({ cursor }),
  showPlaceNames: true,
  setShowPlaceNames: (showPlaceNames) => set({ showPlaceNames }),
}));

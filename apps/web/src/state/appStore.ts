import { create } from "zustand";

export type Stage = "library" | "editor" | "planner" | "run" | "report";

export interface StageInfo {
  id: Stage;
  label: string;
  title: string;
  description: string;
  /** Plan milestones that deliver this stage. */
  milestone: string;
}

export const STAGES: readonly StageInfo[] = [
  {
    id: "library",
    label: "Library",
    title: "Scenario library",
    description: "Create, open, import and export scenarios.",
    milestone: "Milestone 5",
  },
  {
    id: "editor",
    label: "Editor",
    title: "Scenario editor",
    description:
      "Draw the target area on the globe, adjust the theater, choose attacker and defender, allocate forces with arrival times, and set objectives.",
    milestone: "Milestones 1 and 4",
  },
  {
    id: "planner",
    label: "Planner",
    title: "Operation planner",
    description:
      "Give each side's units their opening orders, then phases that start at a set time or when something happens, each with new orders for some of its units.",
    milestone: "Milestone 4",
  },
  {
    id: "run",
    label: "Run",
    title: "Live run",
    description: "Watch the operation play out at sped-up time. Pause at any moment to change orders. Own-side view or spectator view.",
    milestone: "Milestone 2",
  },
  {
    id: "report",
    label: "Report",
    title: "After-action report",
    description: "Timeline, losses by type, area control over time, and odds across many runs of the same plan, with every assumption listed.",
    milestone: "Milestone 5",
  },
];

export interface CursorPosition {
  lon: number;
  lat: number;
}

interface AppState {
  stage: Stage;
  setStage: (stage: Stage) => void;
  cursor: CursorPosition | null;
  setCursor: (cursor: CursorPosition | null) => void;
  /** Country borders and country/city names over the satellite map. */
  showMapLabels: boolean;
  setShowMapLabels: (show: boolean) => void;
}

export const useAppStore = create<AppState>()((set) => ({
  stage: "editor",
  setStage: (stage) => set({ stage }),
  cursor: null,
  setCursor: (cursor) => set({ cursor }),
  showMapLabels: true,
  setShowMapLabels: (showMapLabels) => set({ showMapLabels }),
}));

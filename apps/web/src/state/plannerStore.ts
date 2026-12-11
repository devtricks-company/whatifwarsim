import type { SideId } from "@whatifsim/sim";
import { create } from "zustand";

/** Where the Planner's orders go: a unit's opening orders, or its orders in one of the side's phases. */
export const OPENING = "opening";

interface PlannerState {
  /** The side whose plan is open. */
  side: SideId;
  /** `OPENING`, or the id of the phase new orders go into. */
  phase: string;
  /** The unit orders are given to, if any. */
  selected: string | null;
  /** Why the last click gave no order, or what it did instead. */
  notice: string | null;
  setSide: (side: SideId) => void;
  setPhase: (phase: string) => void;
  select: (unit: string | null) => void;
  setNotice: (notice: string | null) => void;
}

export const usePlannerStore = create<PlannerState>()((set) => ({
  side: "attacker",
  phase: OPENING,
  selected: null,
  notice: null,
  setSide: (side) => set({ side, phase: OPENING, selected: null, notice: null }),
  setPhase: (phase) => set({ phase, notice: null }),
  select: (selected) => set({ selected, notice: null }),
  setNotice: (notice) => set({ notice }),
}));

import { bboxSizeKm, summarizeGrid, type BakeProgress, type BBox, type GridSummary, type TheaterGrid } from "@whatifsim/geo";
import type { GeoPoint, SideId } from "@whatifsim/sim";
import { useMemo } from "react";
import { create } from "zustand";
import { deriveTheater, MARGIN_KM, type TheaterInfo } from "../editor/targetArea";
import { countryName, SIDE_ROLE } from "../scenario/countries";
import { DEFAULT_DEMO_AREA, DEMO_SEED, demoPlacement, demoSides } from "../scenario/demo";
import {
  boardingProblem,
  findUnit,
  isCarrierTemplate,
  spotFor,
  unitKind,
  withNewUnit,
  withNewUnitAboard,
  withUnitAboard,
  withUnitMoved,
  withUnitRemoved,
} from "../scenario/forces";
import { moreAvailable, ownedPlatforms, platformsInUse } from "../scenario/inventory";
import { forceProblems, type ForceProblem } from "../scenario/problems";
import { SCENARIO_FORMAT, type Controller, type Scenario, type ScenarioUnit, type SideSetup } from "../scenario/types";
import { clampToBox, defaultZones, inZone } from "../scenario/zones";


/** A unit waiting to be put on the map: a new one from a template, or one of the forces being moved. */
export type Placing = { kind: "new"; side: SideId; template: string } | { kind: "move"; unit: string };

/** A deploy zone is at least this big each way, km. */
export const MIN_ZONE_KM = 1;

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
  /** Both sides' forces at H-hour. */
  units: ScenarioUnit[];
  /** Where each side may place its units before H-hour. */
  zones: Record<SideId, BBox>;
  /**
   * "demo": the demo forces and zones, placed again whenever the target area,
   * the margin or the baked terrain changes. "custom": edited by hand; they
   * stay where they are (a new target area only resets the deploy zones).
   */
  forcesFrom: "demo" | "custom";
  /** A unit waiting for a click on the globe to be placed. */
  placing: Placing | null;
  /** Why the last attempt to place a unit or draw a deploy zone failed. */
  forcesNotice: string | null;
  /** The side whose deploy zone is being drawn on the globe. */
  drawingZone: SideId | null;
  /** The deploy zone box being dragged right now. */
  draftZone: BBox | null;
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

  /** Wait for a click on the globe to place a unit; any drawing in progress stops. */
  startPlacing: (placing: Placing) => void;
  cancelPlacing: () => void;
  /**
   * Place the waiting unit at a clicked point; a land unit goes aboard instead
   * if `clicked` (the units drawn where the click was) holds a friendly
   * landing ship or transport helicopter flight. Refused with a notice when
   * the point is not in the side's deploy zone, a land unit would stand in the
   * sea or a ship on land, the carrier has no room, or the country has none
   * left of what a new unit needs.
   */
  placeAt: (point: GeoPoint, clicked?: readonly string[]) => void;
  /** Remove a unit (a carrier with the units aboard it). */
  removeUnit: (id: string) => void;
  /** Go back to the demo forces and zones. */
  resetToDemoForces: () => void;
  /** Remove every unit of both sides. */
  clearForces: () => void;

  startZoneDrawing: (side: SideId) => void;
  setDraftZone: (bbox: BBox | null) => void;
  /** Use the dragged box, cut to the theater, as the side's deploy zone. */
  finishZoneDrawing: (bbox: BBox) => void;
  cancelZoneDrawing: () => void;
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
  ...demoLayout({ targetArea: null, marginKm: MARGIN_KM.default, grid: null, theater: null }),
  forcesFrom: "demo",
  placing: null,
  forcesNotice: null,
  drawingZone: null,
  draftZone: null,
  seed: DEMO_SEED,

  startDrawing: () => set({ drawing: true, draftArea: null, drawError: null, placing: null, drawingZone: null, draftZone: null }),
  cancelDrawing: () => set({ drawing: false, draftArea: null }),
  setDraftArea: (draftArea) => set({ draftArea }),
  finishDrawing: (result) => {
    if ("error" in result) {
      set({ drawing: false, draftArea: null, drawError: result.error });
      return;
    }
    const s = get();
    const placed = { targetArea: result.bbox, theater: deriveTheater(result.bbox, s.marginKm) };
    const forces = s.forcesFrom === "demo" ? demoLayout({ ...s, ...placed }) : { zones: defaultZones(result.bbox, placed.theater.theater) };
    set({ drawing: false, draftArea: null, drawError: null, ...placed, ...forces });
  },
  // A drawing error describes the last drag only: any later editor action clears it.
  setMarginKm: (marginKm) => {
    const s = get();
    const theater = s.targetArea ? deriveTheater(s.targetArea, marginKm) : null;
    const forces = s.forcesFrom === "demo" ? demoLayout({ ...s, marginKm, theater }) : {};
    set({ marginKm, theater, drawError: null, ...forces });
  },

  bakeStarted: () => set({ bake: { status: "baking", progress: null }, drawError: null }),
  bakeProgressed: (progress) => set({ bake: { status: "baking", progress } }),
  bakeFinished: (grid) => {
    const s = get();
    set({ bake: { status: "idle" }, grid, gridSummary: summarizeGrid(grid), ...(s.forcesFrom === "demo" ? demoLayout({ ...s, grid }) : {}) });
  },
  bakeFailed: (message) => set({ bake: { status: "error", message } }),
  bakeCancelled: () => set({ bake: { status: "idle" } }),
  setShowGrid: (showGrid) => set({ showGrid }),

  setSideCountry: (side, country) => set((s) => ({ sides: { ...s.sides, [side]: { ...s.sides[side], country } } })),
  setSideController: (side, controller) => set((s) => ({ sides: { ...s.sides, [side]: { ...s.sides[side], controller } } })),

  startPlacing: (placing) => set({ placing, forcesNotice: null, drawing: false, draftArea: null, drawingZone: null, draftZone: null }),
  cancelPlacing: () => set({ placing: null, forcesNotice: null }),
  placeAt: (point, clicked = []) => {
    const s = get();
    const p = s.placing;
    if (!p) return;
    const moving = p.kind === "move" ? findUnit(s.units, p.unit) : undefined;
    if (p.kind === "move" && !moving) {
      set({ placing: null });
      return;
    }
    const side = p.kind === "new" ? p.side : moving!.side;
    const template = p.kind === "new" ? p.template : moving!.unit.template;
    const notice = (forcesNotice: string) => set({ forcesNotice });
    if (p.kind === "new") {
      const { country } = s.sides[side];
      if (moreAvailable(template, ownedPlatforms(country), platformsInUse(s.units, side)) < 1) {
        notice(`${countryName(country ?? "")} has none left of what this unit needs.`);
        return;
      }
    }
    const carrier = unitKind(template) === "land" ? s.units.find((u) => clicked.includes(u.id) && u.side === side && isCarrierTemplate(u.template)) : undefined;
    if (carrier) {
      if (moving?.carrier?.id === carrier.id) {
        set({ placing: null, forcesNotice: null });
        return;
      }
      const problem = boardingProblem(carrier, template);
      if (problem) return notice(problem);
      const units = p.kind === "new" ? withNewUnitAboard(s.units, carrier.id, template) : withUnitAboard(s.units, p.unit, carrier.id);
      set({ units, placing: null, forcesNotice: null, forcesFrom: "custom" });
      return;
    }
    const spot = spotFor(template, point, currentGrid(s));
    if (!spot.ok) return notice(spot.reason);
    if (!inZone(s.zones[side], spot.position)) return notice(`Place it inside the ${SIDE_ROLE[side].toLowerCase()}'s deploy zone.`);
    const units = p.kind === "new" ? withNewUnit(s.units, side, template, spot.position) : withUnitMoved(s.units, p.unit, spot.position);
    set({ units, placing: null, forcesNotice: null, forcesFrom: "custom" });
  },
  removeUnit: (id) =>
    set((s) => ({
      units: withUnitRemoved(s.units, id),
      forcesFrom: "custom",
      placing: s.placing?.kind === "move" && s.placing.unit === id ? null : s.placing,
      forcesNotice: null,
    })),
  resetToDemoForces: () => set((s) => ({ ...demoLayout(s), forcesFrom: "demo", placing: null, forcesNotice: null })),
  clearForces: () => set({ units: [], forcesFrom: "custom", placing: null, forcesNotice: null }),

  startZoneDrawing: (side) => set({ drawingZone: side, draftZone: null, forcesNotice: null, placing: null, drawing: false, draftArea: null }),
  setDraftZone: (draftZone) => set({ draftZone }),
  finishZoneDrawing: (bbox) => {
    const s = get();
    const side = s.drawingZone;
    if (!side) return;
    const zone = clampToBox(bbox, theaterBox(s));
    const size = zone ? bboxSizeKm(zone) : null;
    if (!zone || !size || size.widthKm < MIN_ZONE_KM || size.heightKm < MIN_ZONE_KM) {
      set({ drawingZone: null, draftZone: null, forcesNotice: `Drag a larger box inside the theater: a deploy zone is at least ${MIN_ZONE_KM} km each way.` });
      return;
    }
    set({ drawingZone: null, draftZone: null, forcesNotice: null, zones: { ...s.zones, [side]: zone }, forcesFrom: "custom" });
  },
  cancelZoneDrawing: () => set({ drawingZone: null, draftZone: null }),
}));

/** The scenario being edited, as plain data. */
export function scenarioOf(s: Pick<ScenarioState, "targetArea" | "marginKm" | "sides" | "units" | "zones" | "seed">): Scenario {
  return { format: SCENARIO_FORMAT, targetArea: s.targetArea, marginKm: s.marginKm, sides: s.sides, units: s.units, zones: s.zones, seed: s.seed };
}

/** What has to be fixed in the forces before a run can start (recomputed only when the forces, zones, sides or terrain change). */
export function useForceProblems(): ForceProblem[] {
  const units = useScenarioStore((s) => s.units);
  const zones = useScenarioStore((s) => s.zones);
  const sides = useScenarioStore((s) => s.sides);
  const grid = useScenarioStore(currentGrid);
  return useMemo(() => forceProblems({ units, zones, sides }, grid), [units, zones, sides, grid]);
}

/** The theater the forces stand in: around the target area, or around central Crete before one is drawn. */
export function theaterBox(s: Pick<ScenarioState, "theater" | "marginKm">): BBox {
  return (s.theater ?? deriveTheater(DEFAULT_DEMO_AREA, s.marginKm)).theater;
}

/** The demo forces and their zones, in the target area (central Crete before one is drawn), on the baked grid if it is current. */
function demoLayout(s: Pick<ScenarioState, "targetArea" | "marginKm" | "grid" | "theater">): Pick<ScenarioState, "units" | "zones"> {
  return demoPlacement(s.targetArea ?? DEFAULT_DEMO_AREA, theaterBox(s), currentGrid(s));
}

/** The baked grid, if it matches the current theater. */
export function currentGrid(s: Pick<ScenarioState, "grid" | "theater">): TheaterGrid | null {
  return s.grid && s.theater && sameBBox(s.grid.bbox, s.theater.theater) ? s.grid : null;
}

function sameBBox(a: BBox, b: BBox): boolean {
  return a.west === b.west && a.south === b.south && a.east === b.east && a.north === b.north;
}

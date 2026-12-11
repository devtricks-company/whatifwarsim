import { bboxSizeKm, summarizeGrid, type BakeProgress, type BBox, type GridSummary, type TheaterGrid } from "@whatifsim/geo";
import type { GeoPoint, OrderSpec, PhaseStart, SideId } from "@whatifsim/sim";
import { useMemo } from "react";
import { create } from "zustand";
import { sameRef, withAssumption, type Assumption, type AssumptionRef } from "../assumptions/overrides";
import { deriveTheater, MARGIN_KM, type TheaterInfo } from "../editor/targetArea";
import { countryName, SIDE_ROLE } from "../scenario/countries";
import { DEFAULT_DEMO_AREA, DEMO_SEED, demoPlacement, demoSides } from "../scenario/demo";
import {
  airbaseAt,
  airbaseSpot,
  boardingProblem,
  findUnit,
  isCarrierTemplate,
  spotFor,
  unitKind,
  withAirbaseMoved,
  withAirbaseRemoved,
  withAvailability,
  withNewAirbase,
  withNewUnit,
  withNewUnitAboard,
  withUnitAboard,
  withUnitMoved,
  withUnitRemoved,
} from "../scenario/forces";
import { moreAvailable, ownedPlatforms, platformsInUse } from "../scenario/inventory";
import { objectiveSpot, withNewObjective, withObjectiveMoved, withObjectiveRadius, withObjectiveRemoved } from "../scenario/objectives";
import {
  planProblems,
  prunePhases,
  withNewPhase,
  withPhaseRemoved,
  withPhaseRenamed,
  withPhaseStart,
  withTaskOrders,
  withTaskRemoved,
  type PlanProblem,
} from "../scenario/phases";
import { forceProblems, type ForceProblem } from "../scenario/problems";
import {
  DEFAULT_VICTORY,
  SCENARIO_FORMAT,
  type Availability,
  type Controller,
  type Scenario,
  type ScenarioAirbase,
  type ScenarioObjective,
  type ScenarioPhase,
  type ScenarioUnit,
  type SideSetup,
  type VictoryConditions,
} from "../scenario/types";
import { clampToBox, defaultZones, inZone } from "../scenario/zones";


/** What is waiting to be put on the map: a new unit from a template, a new airbase or objective, or one being moved. */
export type Placing =
  | { kind: "new"; side: SideId; template: string }
  | { kind: "move"; unit: string }
  | { kind: "newAirbase"; side: SideId }
  | { kind: "moveAirbase"; airbase: string }
  | { kind: "newObjective" }
  | { kind: "moveObjective"; objective: string };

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
  /** Both sides' forces: in place at H-hour, or arriving later. */
  units: ScenarioUnit[];
  /** Both sides' airbases, where their flights are based. */
  airbases: ScenarioAirbase[];
  /** What the attacker has to take. */
  objectives: ScenarioObjective[];
  /** How a run is decided (when there are objectives). */
  victory: VictoryConditions;
  /** Both sides' plans after their opening orders (see the Planner). */
  phases: ScenarioPhase[];
  /** Where each side may place its units and airbases. */
  zones: Record<SideId, BBox>;
  /**
   * "demo": the demo forces, airbases, objectives and zones, placed again whenever the target area,
   * the margin or the baked terrain changes. "custom": edited by hand; they
   * stay where they are (a new target area only resets the deploy zones).
   */
  forcesFrom: "demo" | "custom";
  /** A unit or airbase waiting for a click on the globe to be placed. */
  placing: Placing | null;
  /** Why the last attempt to place a unit or airbase, or to draw a deploy zone, failed. */
  forcesNotice: string | null;
  /** The side whose deploy zone is being drawn on the globe. */
  drawingZone: SideId | null;
  /** The deploy zone box being dragged right now. */
  draftZone: BBox | null;
  /** Seed of the run's random numbers. */
  seed: number;
  /** Numbers from the data the scenario runs with instead of the data's own. */
  assumptions: Assumption[];
  /** Raised each time a whole scenario is loaded (opened from the library, a new one, the demo): the globe flies to its theater. */
  loadCount: number;

  /**
   * Replace the scenario being edited with another one and the baked grid it
   * was saved with (null: none, the old grid is dropped too). Anything half
   * done (drawing, placing, a deploy zone) stops. `forcesFrom` "demo": the
   * forces are the demo's, placed again when the area or terrain changes.
   */
  loadScenario: (scenario: Scenario, grid: TheaterGrid | null, forcesFrom?: "demo" | "custom") => void;
  /** Run with this number instead of the data's (back to the data's value: the change is dropped). */
  setAssumption: (assumption: Assumption) => void;
  /** Go back to the data's value of a number, or of every number (no ref). */
  resetAssumption: (ref?: AssumptionRef) => void;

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
  /** The AI doctrine the computer plays the side by (an id from packages/data/ai). */
  setSideDoctrine: (side: SideId, doctrine: string) => void;

  /** Wait for a click on the globe to place a unit or airbase; any drawing in progress stops. */
  startPlacing: (placing: Placing) => void;
  cancelPlacing: () => void;
  /**
   * Place what is waiting at a clicked point. A land unit goes aboard instead
   * if `clicked` (the units drawn where the click was, nearest first) holds a
   * friendly landing ship or transport helicopter flight; a flight is based at
   * the side's airbase clicked (`clickedAirbases`) or nearest the point. An
   * airbase moved takes its flights with it. Refused with a notice when the
   * point is not in the side's deploy zone, a land unit or airbase would
   * stand in the sea or a ship on land, no airbase of the side is there for
   * a flight, the carrier has no room, or the country has none left of what
   * a new unit needs.
   */
  placeAt: (point: GeoPoint, clicked?: readonly string[], clickedAirbases?: readonly string[]) => void;
  /** Remove a unit (a carrier with the units aboard it). */
  removeUnit: (id: string) => void;
  /** Remove an airbase and the flights based there. */
  removeAirbase: (id: string) => void;
  removeObjective: (id: string) => void;
  setObjectiveRadius: (id: string, radiusKm: number) => void;
  /** Change how a run is decided. */
  setVictory: (victory: Partial<VictoryConditions>) => void;

  /** Add a phase at the end of the side's plan; returns its id. */
  addPhase: (side: SideId) => string;
  removePhase: (id: string) => void;
  renamePhase: (id: string, name: string) => void;
  setPhaseStart: (id: string, start: PhaseStart) => void;
  /**
   * Set a unit's orders: its opening orders (`phase` "opening") or its orders
   * in a phase. An empty list: hold (in a phase, hold where it is when the
   * phase starts).
   */
  setPlanOrders: (phase: string, unit: string, orders: OrderSpec[]) => void;
  /** Take a unit out of a phase (the phase leaves it alone), or clear its opening orders. */
  removeFromPhase: (phase: string, unit: string) => void;
  /** When a unit (not one aboard) joins the fight. */
  setAvailability: (id: string, available: Availability) => void;
  /** Go back to the demo forces, airbases, objectives and zones. */
  resetToDemoForces: () => void;
  /** Remove every unit of both sides (their airbases stay). */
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
  victory: { ...DEFAULT_VICTORY },
  forcesFrom: "demo",
  placing: null,
  forcesNotice: null,
  drawingZone: null,
  draftZone: null,
  seed: DEMO_SEED,
  assumptions: [],
  loadCount: 0,

  loadScenario: (scenario, grid, forcesFrom = "custom") =>
    set((s) => ({
      targetArea: scenario.targetArea,
      marginKm: scenario.marginKm,
      theater: scenario.targetArea ? deriveTheater(scenario.targetArea, scenario.marginKm) : null,
      sides: scenario.sides,
      units: scenario.units,
      airbases: scenario.airbases,
      objectives: scenario.objectives,
      victory: scenario.victory,
      phases: scenario.phases,
      zones: scenario.zones,
      seed: scenario.seed,
      assumptions: scenario.assumptions,
      forcesFrom,
      grid,
      gridSummary: grid ? summarizeGrid(grid) : null,
      bake: { status: "idle" },
      drawing: false,
      draftArea: null,
      drawError: null,
      placing: null,
      forcesNotice: null,
      drawingZone: null,
      draftZone: null,
      loadCount: s.loadCount + 1,
    })),

  setAssumption: (assumption) => set((s) => ({ assumptions: withAssumption(s.assumptions, assumption) })),
  resetAssumption: (ref) => set((s) => ({ assumptions: ref ? s.assumptions.filter((a) => !sameRef(a, ref)) : [] })),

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
  setSideDoctrine: (side, doctrine) => set((s) => ({ sides: { ...s.sides, [side]: { ...s.sides[side], doctrine } } })),

  startPlacing: (placing) => set({ placing, forcesNotice: null, drawing: false, draftArea: null, drawingZone: null, draftZone: null }),
  cancelPlacing: () => set({ placing: null, forcesNotice: null }),
  placeAt: (point, clicked = [], clickedAirbases = []) => {
    const s = get();
    const p = s.placing;
    if (!p) return;
    const notice = (forcesNotice: string) => set({ forcesNotice });
    if (p.kind === "newObjective" || p.kind === "moveObjective") {
      const spot = objectiveSpot(point, currentGrid(s));
      if (!spot.ok) return notice(spot.reason);
      if (!inZone(theaterBox(s), spot.position)) return notice("Place it inside the theater.");
      const objectives = p.kind === "newObjective" ? withNewObjective(s.objectives, spot.position) : withObjectiveMoved(s.objectives, p.objective, spot.position);
      set({ objectives, placing: null, forcesNotice: null, forcesFrom: "custom" });
      return;
    }
    if (p.kind === "newAirbase" || p.kind === "moveAirbase") {
      const base = p.kind === "moveAirbase" ? s.airbases.find((b) => b.id === p.airbase) : undefined;
      if (p.kind === "moveAirbase" && !base) {
        set({ placing: null });
        return;
      }
      const side = p.kind === "newAirbase" ? p.side : base!.side;
      const spot = airbaseSpot(point, currentGrid(s));
      if (!spot.ok) return notice(spot.reason);
      if (!inZone(s.zones[side], spot.position)) return notice(`Place it inside the ${SIDE_ROLE[side].toLowerCase()}'s deploy zone.`);
      const placed = base ? withAirbaseMoved(s.units, s.airbases, base.id, spot.position) : { units: s.units, airbases: withNewAirbase(s.airbases, side, spot.position) };
      set({ ...placed, placing: null, forcesNotice: null, forcesFrom: "custom" });
      return;
    }
    const moving = p.kind === "move" ? findUnit(s.units, p.unit) : undefined;
    if (p.kind === "move" && !moving) {
      set({ placing: null });
      return;
    }
    const side = p.kind === "new" ? p.side : moving!.side;
    const template = p.kind === "new" ? p.template : moving!.unit.template;
    const role = SIDE_ROLE[side].toLowerCase();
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
    if (unitKind(template) === "flight") {
      const base = airbaseAt(s.airbases, side, point, clickedAirbases);
      if (!base) {
        const hasBase = s.airbases.some((b) => b.side === side);
        return notice(hasBase ? `Click one of the ${role}'s airbases to base the flight there.` : `The ${role} has no airbase yet: add one first.`);
      }
      const units = p.kind === "new" ? withNewUnit(s.units, side, template, base.position, base.id) : withUnitMoved(s.units, p.unit, base.position, base.id);
      set({ units, placing: null, forcesNotice: null, forcesFrom: "custom" });
      return;
    }
    const spot = spotFor(template, point, currentGrid(s));
    if (!spot.ok) return notice(spot.reason);
    if (!inZone(s.zones[side], spot.position)) return notice(`Place it inside the ${role}'s deploy zone.`);
    const units = p.kind === "new" ? withNewUnit(s.units, side, template, spot.position) : withUnitMoved(s.units, p.unit, spot.position);
    set({ units, placing: null, forcesNotice: null, forcesFrom: "custom" });
  },
  removeUnit: (id) =>
    set((s) => ({
      ...unitsAndPlans(s, withUnitRemoved(s.units, id)),
      forcesFrom: "custom",
      placing: s.placing?.kind === "move" && s.placing.unit === id ? null : s.placing,
      forcesNotice: null,
    })),
  removeAirbase: (id) =>
    set((s) => {
      const { units, airbases } = withAirbaseRemoved(s.units, s.airbases, id);
      return {
        ...unitsAndPlans(s, units),
        airbases,
      forcesFrom: "custom",
        placing: s.placing?.kind === "moveAirbase" && s.placing.airbase === id ? null : s.placing,
        forcesNotice: null,
      };
    }),
  removeObjective: (id) =>
    set((s) => ({
      objectives: withObjectiveRemoved(s.objectives, id),
      forcesFrom: "custom",
      placing: s.placing?.kind === "moveObjective" && s.placing.objective === id ? null : s.placing,
      forcesNotice: null,
    })),
  setObjectiveRadius: (id, radiusKm) => set((s) => ({ objectives: withObjectiveRadius(s.objectives, id, radiusKm), forcesFrom: "custom" })),
  setVictory: (victory) => set((s) => ({ victory: { ...s.victory, ...victory } })),

  addPhase: (side) => {
    const phases = withNewPhase(get().phases, side);
    set({ phases, forcesFrom: "custom" });
    return phases.at(-1)!.id;
  },
  removePhase: (id) => set((s) => ({ phases: withPhaseRemoved(s.phases, id), forcesFrom: "custom" })),
  renamePhase: (id, name) => set((s) => ({ phases: withPhaseRenamed(s.phases, id, name), forcesFrom: "custom" })),
  setPhaseStart: (id, start) => set((s) => ({ phases: withPhaseStart(s.phases, id, start), forcesFrom: "custom" })),
  setPlanOrders: (phase, unit, orders) =>
    set((s) =>
      phase === "opening"
        ? { units: s.units.map((u) => (u.id === unit ? { ...u, orders } : u)), forcesFrom: "custom" }
        : { phases: withTaskOrders(s.phases, phase, unit, orders), forcesFrom: "custom" },
    ),
  removeFromPhase: (phase, unit) =>
    set((s) =>
      phase === "opening"
        ? { units: s.units.map((u) => (u.id === unit ? { ...u, orders: [] } : u)), forcesFrom: "custom" }
        : { phases: withTaskRemoved(s.phases, phase, unit), forcesFrom: "custom" },
    ),
  setAvailability: (id, available) => set((s) => ({ units: withAvailability(s.units, id, available), forcesFrom: "custom" })),
  resetToDemoForces: () => set((s) => ({ ...demoLayout(s), forcesFrom: "demo", placing: null, forcesNotice: null })),
  clearForces: () => set((s) => ({ ...unitsAndPlans(s, []), placing: null, forcesNotice: null })),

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
export function scenarioOf(
  s: Pick<ScenarioState, "targetArea" | "marginKm" | "sides" | "units" | "airbases" | "objectives" | "victory" | "phases" | "zones" | "seed" | "assumptions">,
): Scenario {
  return {
    format: SCENARIO_FORMAT,
    targetArea: s.targetArea,
    marginKm: s.marginKm,
    sides: s.sides,
    units: s.units,
    airbases: s.airbases,
    objectives: s.objectives,
    victory: s.victory,
    phases: s.phases,
    zones: s.zones,
    seed: s.seed,
    assumptions: s.assumptions,
  };
}

/** The scenario being edited, as a saved scenario holds it (a new object only when one of its parts changes). */
export function useScenario(): Scenario {
  const targetArea = useScenarioStore((s) => s.targetArea);
  const marginKm = useScenarioStore((s) => s.marginKm);
  const sides = useScenarioStore((s) => s.sides);
  const units = useScenarioStore((s) => s.units);
  const airbases = useScenarioStore((s) => s.airbases);
  const objectives = useScenarioStore((s) => s.objectives);
  const victory = useScenarioStore((s) => s.victory);
  const phases = useScenarioStore((s) => s.phases);
  const zones = useScenarioStore((s) => s.zones);
  const seed = useScenarioStore((s) => s.seed);
  const assumptions = useScenarioStore((s) => s.assumptions);
  return useMemo(
    () => scenarioOf({ targetArea, marginKm, sides, units, airbases, objectives, victory, phases, zones, seed, assumptions }),
    [targetArea, marginKm, sides, units, airbases, objectives, victory, phases, zones, seed, assumptions],
  );
}

/** What has to be fixed in the scenario before a run can start (recomputed only when what it depends on changes). */
export function useForceProblems(): ForceProblem[] {
  const units = useScenarioStore((s) => s.units);
  const airbases = useScenarioStore((s) => s.airbases);
  const objectives = useScenarioStore((s) => s.objectives);
  const victory = useScenarioStore((s) => s.victory);
  const zones = useScenarioStore((s) => s.zones);
  const sides = useScenarioStore((s) => s.sides);
  const targetArea = useScenarioStore((s) => s.targetArea);
  const marginKm = useScenarioStore((s) => s.marginKm);
  const grid = useScenarioStore(currentGrid);
  return useMemo(
    () => forceProblems({ units, airbases, objectives, victory, zones, sides, targetArea, marginKm }, grid),
    [units, airbases, objectives, victory, zones, sides, targetArea, marginKm, grid],
  );
}

/** The theater the forces stand in: around the target area, or around central Crete before one is drawn. */
export function theaterBox(s: Pick<ScenarioState, "theater" | "marginKm">): BBox {
  return (s.theater ?? deriveTheater(DEFAULT_DEMO_AREA, s.marginKm)).theater;
}

/** The demo forces, airbases, objectives and zones, in the target area (central Crete before one is drawn), on the baked grid if it is current. */
function demoLayout(
  s: Pick<ScenarioState, "targetArea" | "marginKm" | "grid" | "theater">,
): Pick<ScenarioState, "units" | "airbases" | "objectives" | "phases" | "zones"> {
  return demoPlacement(s.targetArea ?? DEFAULT_DEMO_AREA, theaterBox(s), currentGrid(s));
}

/** The baked grid, if it matches the current theater. */
export function currentGrid(s: Pick<ScenarioState, "grid" | "theater">): TheaterGrid | null {
  return s.grid && s.theater && sameBBox(s.grid.bbox, s.theater.theater) ? s.grid : null;
}

function sameBBox(a: BBox, b: BBox): boolean {
  return a.west === b.west && a.south === b.south && a.east === b.east && a.north === b.north;
}

/** New forces, with the plans fitted to them: no orders left for units that are gone, or naming them. */
function unitsAndPlans(s: Pick<ScenarioState, "phases">, units: ScenarioUnit[]): Pick<ScenarioState, "units" | "phases" | "forcesFrom"> {
  return { units, phases: prunePhases(s.phases, units), forcesFrom: "custom" };
}

/** What has to be fixed in the plans before a run can start (recomputed only when the plans, forces or objectives change). */
export function usePlanProblems(): PlanProblem[] {
  const phases = useScenarioStore((s) => s.phases);
  const units = useScenarioStore((s) => s.units);
  const objectives = useScenarioStore((s) => s.objectives);
  return useMemo(() => planProblems({ phases, units, objectives }), [phases, units, objectives]);
}

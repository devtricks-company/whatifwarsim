import type { TheaterGrid } from "@whatifsim/geo";
import type { GeoPoint, SideId, SimEvent, TargetClass } from "@whatifsim/sim";
import { create } from "zustand";
import { demoSides } from "../scenario/demo";
import type { ScenarioAirbase, SideSetup } from "../scenario/types";
import type { RunRecord } from "../report/record";
import type { Assumption } from "../assumptions/overrides";
import { BASE_RULES, type RuleSet } from "../run/simRules";
import { DEFAULT_SPEED, type SimSnapshot, type UnitView } from "../workers/protocol";

/**
 * Whose eyes the globe and log show: everything (spectator), or only what one
 * side knows: its own units and the enemy units it has spotted (fog of war).
 */
export type ViewMode = "all" | SideId;

/** A unit as the UI remembers it, also after it is destroyed (for names in the log). */
export interface KnownUnit {
  side: SideId;
  name: string;
  targetClass: TargetClass;
  /** A flight (aircraft) rather than a land unit. */
  flight: boolean;
}

/** Platforms lost so far, by side and platform id. */
export type LossTally = Record<SideId, Record<string, number>>;

/** Most events kept for the on-screen log. */
const LOG_LIMIT = 200;

/** What a run starts with, besides the world: labels for its report and panels, and the rules it was built with. */
export interface RunStart {
  sides: Record<SideId, SideSetup>;
  airbases?: ScenarioAirbase[];
  /** The scenario's name. */
  title?: string;
  /** The numbers the scenario changed from the data. */
  assumptions?: Assumption[];
  /** The rules the world was built with (the data's, with those changes). */
  rules?: RuleSet;
}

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
  /** The sides as they were set up when the run started (editing them in the Editor changes the next run). */
  sides: Record<SideId, SideSetup>;
  /** The scenario's airbases when the run started, for their names. */
  airbases: ScenarioAirbase[];
  /** The scenario's name when the run started. */
  title: string;
  /** The numbers the scenario changed from the data when the run started. */
  assumptions: Assumption[];
  /** The rules the run was built with: the data's, with the scenario's assumptions changed. Handing a side over mid-run uses its doctrines. */
  rules: RuleSet;
  /** The run's record as last sent by the worker (see `simClient.requestReport`); null until asked for. */
  report: RunRecord | null;
  /** Unit whose orders are being shown and edited. */
  selectedUnitId: string | null;
  /** Feedback on the last attempt to give an order (e.g. a point outside the theater, or a rejected attack). */
  notice: string | null;
  /** Every unit of this run so far, by id, including destroyed ones. */
  knownUnits: Record<string, KnownUnit>;
  /** Platforms each side has lost so far (counted from every event, not only the ones kept in the log). */
  losses: LossTally;
  /** Speed chosen in the UI. */
  speed: number;
  /** Kept across runs. */
  view: ViewMode;
  error: string | null;
  /** A new run: its id, the baked grid, and what it was started with (missing parts: none, and the data's rules). */
  beginRun: (runId: number, theater: TheaterGrid | null, start: RunStart) => void;
  receiveSnapshot: (snapshot: SimSnapshot) => void;
  /** The record of run `runId` (ignored if another run has started since). */
  receiveReport: (runId: number, record: RunRecord) => void;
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
  sides: demoSides(),
  airbases: [],
  title: "",
  assumptions: [],
  rules: BASE_RULES,
  report: null,
  selectedUnitId: null,
  notice: null,
  knownUnits: {},
  losses: { attacker: {}, defender: {} },
  speed: DEFAULT_SPEED,
  view: "all",
  error: null,
  beginRun: (runId, theater, { sides, airbases = [], title = "", assumptions = [], rules = BASE_RULES }) =>
    set({
      runId,
      theater,
      sides,
      airbases,
      title,
      assumptions,
      rules,
      report: null,
      snapshot: null,
      log: [],
      paths: {},
      selectedUnitId: null,
      notice: null,
      error: null,
      knownUnits: {},
      losses: { attacker: {}, defender: {} },
    }),
  receiveSnapshot: (snapshot) => {
    const state = get();
    if (snapshot.runId !== state.runId) return;
    const log = snapshot.newEvents.length ? [...state.log, ...snapshot.newEvents].slice(-LOG_LIMIT) : state.log;
    // Units aboard ships too: the log names them, and counts their losses.
    const knownUnits = rememberUnits(state.knownUnits, snapshot.units.flatMap((u) => [u, ...u.embarked]));
    const losses = tallyLosses(state.losses, snapshot.newEvents, knownUnits);
    // Only the player's own orders: the computer's and the plan's are not the player's to fix.
    const rejected = [...snapshot.newEvents].reverse().find((e) => e.type === "commandRejected" && e.payload?.by === undefined);
    // A unit that is gone cannot stay selected.
    const selectedUnitId = state.selectedUnitId && snapshot.units.some((u) => u.id === state.selectedUnitId) ? state.selectedUnitId : null;
    set({
      snapshot,
      receivedAt: performance.now(),
      log,
      paths: mergePaths(state.paths, snapshot),
      knownUnits,
      losses,
      selectedUnitId,
      ...(rejected ? { notice: `Order not given: ${String(rejected.payload?.reason)}.` } : {}),
    });
  },
  receiveReport: (runId, report) => {
    if (runId === get().runId) set({ report });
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

/** `previous` plus any units it does not have yet; `previous` itself when there are none. */
export function rememberUnits(
  previous: Record<string, KnownUnit>,
  units: readonly (Pick<UnitView, "id" | "side" | "name" | "targetClass"> & Partial<Pick<UnitView, "flight">>)[],
): Record<string, KnownUnit> {
  let next: Record<string, KnownUnit> | null = null;
  for (const u of units) {
    if (previous[u.id]) continue;
    next ??= { ...previous };
    next[u.id] = { side: u.side, name: u.name, targetClass: u.targetClass, flight: !!u.flight };
  }
  return next ?? previous;
}

/** `previous` plus the platforms lost in `events`; `previous` itself when there are none. */
export function tallyLosses(previous: LossTally, events: readonly SimEvent[], units: Record<string, KnownUnit>): LossTally {
  let next: LossTally | null = null;
  for (const e of events) {
    if (e.type !== "losses") continue;
    const side = units[String(e.payload?.unit)]?.side;
    if (!side) continue;
    next ??= { attacker: { ...previous.attacker }, defender: { ...previous.defender } };
    for (const [platform, n] of Object.entries(e.payload!.lost as Record<string, number>)) next[side][platform] = (next[side][platform] ?? 0) + n;
  }
  return next ?? previous;
}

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

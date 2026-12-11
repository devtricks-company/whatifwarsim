import type { TheaterGrid } from "@whatifsim/geo";
import { useMemo } from "react";
import { create } from "zustand";
import { bakeClient } from "../editor/bakeClient";
import { checkSaved, CURRENT_ENGINE, decodeScenarioFile, encodeScenarioFile, scenarioFileName, type SavedScenario } from "../library/file";
import { indexedDbStorage, type LibraryEntry, type LibraryStorage } from "../library/storage";
import { blankScenario } from "../scenario/blank";
import { demoScenario } from "../scenario/demo";
import type { Scenario } from "../scenario/types";
import { OPENING, usePlannerStore } from "./plannerStore";
import { currentGrid, scenarioOf, useScenarioStore } from "./scenarioStore";

export const DEMO_NAME = "Demo operation";
export const DEMO_DESCRIPTION =
  "Placeholder forces on central Crete: the attacker's armour, infantry, artillery, air and (with baked terrain) ships and a landing, against a defender holding two objectives.";
export const NEW_NAME = "Untitled scenario";
/** Said when an entry was deleted (in another tab, say) after the list was read. */
const GONE = "That scenario is no longer in the library.";

/** The scenario being edited, as the library knows it. */
export interface CurrentScenario {
  /** The library entry it was opened from or last saved to; null if it is not in the library. */
  id: string | null;
  name: string;
  description: string;
  /** What it was when last opened or saved (see `baselineOf`), to tell whether it has changed since. */
  baseline: string;
  /** The baked grid it was opened or saved with. */
  baselineGrid: TheaterGrid | null;
}

export type LibraryStatus = "loading" | "ready" | "unavailable";

export interface LibraryNotice {
  kind: "info" | "error";
  text: string;
}

/** A scenario file ready to download. */
export interface ExportedFile {
  fileName: string;
  text: string;
}

interface LibraryState {
  /** "unavailable": the browser cannot store scenarios (export them instead); `notice` says why. */
  status: LibraryStatus;
  /** The saved scenarios, newest first. */
  entries: LibraryEntry[];
  current: CurrentScenario;
  /** What the last action did, or why it failed. */
  notice: LibraryNotice | null;
  /** True while the library is being read or written. */
  busy: boolean;
  /** The entry the last action saved, added or opened, to point it out in the list. */
  highlight: string | null;

  /** Read the list of saved scenarios again. */
  refresh: () => Promise<void>;
  setName: (name: string) => void;
  setDescription: (description: string) => void;
  /** Save the scenario being edited (with its baked grid, if current) to its library entry, or to a new one. False if it failed. */
  save: () => Promise<boolean>;
  /** Save the scenario being edited as a new library entry, which it then belongs to; the old entry stays as it was. */
  saveAsNew: () => Promise<boolean>;
  /** Replace the scenario being edited with a saved one. False if it could not be read. */
  open: (id: string) => Promise<boolean>;
  /** Replace the scenario being edited with the demo (not in the library until saved). */
  openDemo: () => void;
  /** Replace the scenario being edited with an empty one (not in the library until saved). */
  newScenario: () => void;
  /** Copy a saved scenario to a new entry. */
  duplicate: (id: string) => Promise<void>;
  /** Delete a saved scenario. The scenario being edited stays, no longer saved, if it was this one. */
  remove: (id: string) => Promise<void>;
  /** Add the scenario in a file's text to the library. False if the file was refused (the notice says why). */
  importFile: (text: string) => Promise<boolean>;
  /** The scenario being edited, as it is now, as a file. */
  exportCurrent: () => ExportedFile;
  /** A saved scenario as a file; null if it is gone. */
  exportEntry: (id: string) => Promise<ExportedFile | null>;
  dismissNotice: () => void;
}

let storage: LibraryStorage = indexedDbStorage();

/** Use another storage (tests: `memoryStorage()`). The list is read again on the next `refresh`. */
export function setLibraryStorage(s: LibraryStorage): void {
  storage = s;
}

export const useLibraryStore = create<LibraryState>()((set, get) => {
  /** Run a library read or write, showing a failure as an error notice; null if it failed. */
  async function attempt<T>(work: () => Promise<T>): Promise<T | null> {
    set({ busy: true });
    try {
      return await work();
    } catch (e) {
      set({ notice: { kind: "error", text: e instanceof Error ? e.message : String(e) } });
      return null;
    } finally {
      set({ busy: false });
    }
  }

  async function reload(): Promise<void> {
    try {
      set({ entries: await storage.list(), status: "ready" });
    } catch (e) {
      set({ status: "unavailable", entries: [], notice: { kind: "error", text: e instanceof Error ? e.message : String(e) } });
    }
  }

  /** Save the scenario being edited under `id`, as it is when called (edits made while it is written are not saved). */
  async function saveTo(id: string, name: string): Promise<boolean> {
    const { description } = get().current;
    const editor = useScenarioStore.getState();
    const scenario = scenarioOf(editor);
    const grid = currentGrid(editor);
    const saved = savedNow(name, description, scenario, grid);
    const done = await attempt(() => storage.put(entryOf(id, saved), grid));
    if (done === null) return false;
    set({ current: { id, name, description, baseline: baselineOf(scenario, name, description), baselineGrid: grid }, highlight: id });
    await reload();
    return true;
  }

  return {
    status: "loading",
    entries: [],
    current: currentFor(null, DEMO_NAME, DEMO_DESCRIPTION),
    notice: null,
    busy: false,
    highlight: null,

    refresh: reload,
    setName: (name) => set((s) => ({ current: { ...s.current, name } })),
    setDescription: (description) => set((s) => ({ current: { ...s.current, description } })),

    save: async () => {
      const { current } = get();
      const name = current.name.trim() || NEW_NAME;
      const ok = await saveTo(current.id ?? newId(), name);
      if (ok) set({ notice: { kind: "info", text: `Saved “${name}”.` } });
      return ok;
    },
    saveAsNew: async () => {
      const name = `${get().current.name.trim() || NEW_NAME} (copy)`;
      const ok = await saveTo(newId(), name);
      if (ok) set({ notice: { kind: "info", text: `Saved as “${name}”: you are now editing the copy.` } });
      return ok;
    },

    open: async (id) => {
      // Wrapped: null from `attempt` means the read failed, null inside means there is no such entry.
      const read = await attempt(async () => ({ got: await storage.get(id) }));
      if (read === null) return false;
      const { got } = read;
      if (!got) {
        set({ notice: { kind: "error", text: GONE } });
        await reload();
        return false;
      }
      const { entry } = got;
      const checked = checkSaved({ ...entry, grid: got.grid });
      if (!checked.ok) {
        set({ notice: { kind: "error", text: checked.error } });
        return false;
      }
      loadIntoEditor(checked.value.scenario, checked.value.grid, "custom");
      set({ current: currentFor(entry.id, entry.name, entry.description), highlight: entry.id, notice: { kind: "info", text: `Opened “${entry.name}”.` } });
      return true;
    },
    openDemo: () => {
      loadIntoEditor(demoScenario(null), null, "demo");
      set({ current: currentFor(null, DEMO_NAME, DEMO_DESCRIPTION), highlight: null, notice: { kind: "info", text: "Opened the demo. Save it to keep your changes." } });
    },
    newScenario: () => {
      loadIntoEditor(blankScenario(), null, "custom");
      set({ current: currentFor(null, NEW_NAME, ""), highlight: null, notice: { kind: "info", text: "Started a new scenario: draw its target area in the Editor." } });
    },

    duplicate: async (id) => {
      const copy = await attempt(async () => {
        const got = await storage.get(id);
        if (!got) return "gone" as const;
        const entry = { ...got.entry, id: newId(), name: `${got.entry.name} (copy)`, savedAt: new Date().toISOString() };
        await storage.put(entry, got.grid);
        return entry;
      });
      if (copy === null) return;
      if (copy === "gone") {
        set({ notice: { kind: "error", text: GONE } });
        await reload();
        return;
      }
      set({ highlight: copy.id, notice: { kind: "info", text: `Added “${copy.name}”.` } });
      await reload();
    },
    remove: async (id) => {
      const entry = get().entries.find((e) => e.id === id);
      const done = await attempt(() => storage.remove(id));
      if (done === null) return;
      set((s) => ({
        // The scenario being edited is no longer saved anywhere: every change since it was opened is unsaved, and so is the rest.
        current: s.current.id === id ? { ...s.current, id: null, baseline: "", baselineGrid: null } : s.current,
        highlight: s.highlight === id ? null : s.highlight,
        notice: { kind: "info", text: entry ? `Deleted “${entry.name}”.` : "Deleted." },
      }));
      await reload();
    },

    importFile: async (text) => {
      const decoded = decodeScenarioFile(text);
      if (!decoded.ok) {
        set({ notice: { kind: "error", text: decoded.error } });
        return false;
      }
      const id = newId();
      const saved = { ...decoded.value, name: decoded.value.name.trim() || NEW_NAME, savedAt: new Date().toISOString() };
      const done = await attempt(() => storage.put(entryOf(id, saved), saved.grid));
      if (done === null) return false;
      set({ highlight: id, notice: { kind: "info", text: `Imported “${saved.name}” into the library: open it to edit or run it.` } });
      await reload();
      return true;
    },

    exportCurrent: () => {
      const { name, description } = get().current;
      const editor = useScenarioStore.getState();
      const shownName = name.trim() || NEW_NAME;
      return { fileName: scenarioFileName(shownName), text: encodeScenarioFile(savedNow(shownName, description, scenarioOf(editor), currentGrid(editor))) };
    },
    exportEntry: async (id) => {
      const read = await attempt(async () => ({ got: await storage.get(id) }));
      if (read === null) return null;
      const { got } = read;
      if (!got) {
        set({ notice: { kind: "error", text: GONE } });
        await reload();
        return null;
      }
      const { id: _id, hasGrid: _hasGrid, ...saved } = got.entry;
      return { fileName: scenarioFileName(saved.name), text: encodeScenarioFile({ ...saved, grid: got.grid }) };
    },
    dismissNotice: () => set({ notice: null }),
  };
});

/**
 * True if the scenario being edited (with its name, description and baked
 * grid) differs from when it was last opened or saved: recomputed only when
 * one of those changes.
 */
export function useUnsavedChanges(): boolean {
  const current = useLibraryStore((s) => s.current);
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
  const grid = useScenarioStore(currentGrid);
  return useMemo(() => {
    const scenario = scenarioOf({ targetArea, marginKm, sides, units, airbases, objectives, victory, phases, zones, seed });
    return grid !== current.baselineGrid || baselineOf(scenario, current.name, current.description) !== current.baseline;
  }, [current, targetArea, marginKm, sides, units, airbases, objectives, victory, phases, zones, seed, grid]);
}

/** The same check, outside React. */
export function hasUnsavedChanges(): boolean {
  const { current } = useLibraryStore.getState();
  const editor = useScenarioStore.getState();
  return currentGrid(editor) !== current.baselineGrid || baselineOf(scenarioOf(editor), current.name, current.description) !== current.baseline;
}

/** The scenario being edited, just loaded or saved, as the library knows it. */
function currentFor(id: string | null, name: string, description: string): CurrentScenario {
  const editor = useScenarioStore.getState();
  return { id, name, description, baseline: baselineOf(scenarioOf(editor), name, description), baselineGrid: currentGrid(editor) };
}

/** Put a scenario into the editor: any bake stops, the Planner's selection is cleared, the globe flies to it. */
function loadIntoEditor(scenario: Scenario, grid: TheaterGrid | null, forcesFrom: "demo" | "custom"): void {
  bakeClient.cancel();
  useScenarioStore.getState().loadScenario(scenario, grid, forcesFrom);
  usePlannerStore.setState({ phase: OPENING, selected: null, notice: null });
}

function savedNow(name: string, description: string, scenario: Scenario, grid: TheaterGrid | null): SavedScenario {
  return { name, description, savedAt: new Date().toISOString(), engine: CURRENT_ENGINE, scenario, grid };
}

function entryOf(id: string, { grid, ...saved }: SavedScenario): LibraryEntry {
  return { id, ...saved, hasGrid: grid !== null };
}

/** A scenario with its name and description as one string, the same for equal ones whatever order their keys were written in. */
export function baselineOf(scenario: Scenario, name: string, description: string): string {
  return stableStringify({ scenario, name, description });
}

/** JSON with every object's keys sorted. */
export function stableStringify(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(
          Object.keys(v)
            .sort()
            .map((k) => [k, (v as Record<string, unknown>)[k]]),
        )
      : v,
  );
}

/** A new library id: random, so entries made in different tabs never clash. */
function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

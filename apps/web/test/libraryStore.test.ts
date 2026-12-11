import { beforeEach, describe, expect, it } from "vitest";
import { decodeScenarioFile, memoryStorage } from "../src/library";
import { deriveTheater } from "../src/editor/targetArea";
import { DEFAULT_DEMO_AREA } from "../src/scenario";
import { DEMO_NAME, hasUnsavedChanges, NEW_NAME, setLibraryStorage, stableStringify, useLibraryStore } from "../src/state/libraryStore";
import { OPENING, usePlannerStore } from "../src/state/plannerStore";
import { currentGrid, scenarioOf, useScenarioStore } from "../src/state/scenarioStore";
import { coastalGrid } from "./fixtures";

const editorStart = useScenarioStore.getState();
const libraryStart = useLibraryStore.getState();
const plannerStart = usePlannerStore.getState();

const library = () => useLibraryStore.getState();
const editor = () => useScenarioStore.getState();

/** Draw the demo area as the target area and bake it (with the coastal test grid). */
function drawAndBake() {
  editor().finishDrawing({ bbox: DEFAULT_DEMO_AREA });
  const theater = deriveTheater(DEFAULT_DEMO_AREA, editor().marginKm).theater;
  editor().bakeFinished(coastalGrid(theater));
}

beforeEach(async () => {
  useScenarioStore.setState(editorStart, true);
  useLibraryStore.setState(libraryStart, true);
  usePlannerStore.setState(plannerStart, true);
  setLibraryStorage(memoryStorage());
  await library().refresh();
});

describe("library: the scenario being edited", () => {
  it("starts as the unsaved demo, with no changes", () => {
    expect(library().current).toMatchObject({ id: null, name: DEMO_NAME });
    expect(hasUnsavedChanges()).toBe(false);
    expect(library().status).toBe("ready");
  });

  it("has unsaved changes after an edit, a rename or a bake, and none once saved", async () => {
    editor().removeUnit("a-armour");
    expect(hasUnsavedChanges()).toBe(true);
    expect(await library().save()).toBe(true);
    expect(hasUnsavedChanges()).toBe(false);
    library().setName("Raid");
    expect(hasUnsavedChanges()).toBe(true);
    await library().save();
    drawAndBake();
    expect(hasUnsavedChanges()).toBe(true);
    await library().save();
    expect(hasUnsavedChanges()).toBe(false);
  });

  it("saves to one entry, then to the same entry again", async () => {
    await library().save();
    const id = library().current.id;
    expect(id).not.toBeNull();
    editor().removeUnit("a-armour");
    await library().save();
    expect(library().entries.map((e) => e.id)).toEqual([id]);
    expect(library().entries[0]!.scenario.units.some((u) => u.id === "a-armour")).toBe(false);
  });

  it("saves a blank name as an untitled scenario", async () => {
    library().setName("   ");
    await library().save();
    expect(library().entries[0]!.name).toBe(NEW_NAME);
    expect(library().current.name).toBe(NEW_NAME);
    expect(hasUnsavedChanges()).toBe(false);
  });

  it("keeps the baked grid with the scenario only while it fits the theater", async () => {
    drawAndBake();
    await library().save();
    expect(library().entries[0]!.hasGrid).toBe(true);
    editor().setMarginKm(editor().marginKm + 10);
    await library().save();
    expect(library().entries[0]!.hasGrid).toBe(false);
  });

  it("saves a copy as a new entry, which it then belongs to", async () => {
    library().setName("Raid");
    await library().save();
    const first = library().current.id;
    editor().removeUnit("a-armour");
    await library().saveAsNew();
    expect(library().current.id).not.toBe(first);
    expect(library().current.name).toBe("Raid (copy)");
    expect(library().entries).toHaveLength(2);
    const original = library().entries.find((e) => e.id === first)!;
    expect(original.scenario.units.some((u) => u.id === "a-armour")).toBe(true);
  });
});

describe("library: opening", () => {
  it("opens a saved scenario as it was saved, with its grid, and clears what was half done", async () => {
    drawAndBake();
    library().setName("Raid");
    library().setDescription("With terrain.");
    await library().save();
    const id = library().current.id!;
    const saved = scenarioOf(editor());

    library().newScenario();
    expect(editor().units).toEqual([]);
    expect(editor().grid).toBeNull();
    editor().startPlacing({ kind: "newObjective" });
    usePlannerStore.getState().select("a-armour");
    const loads = editor().loadCount;

    expect(await library().open(id)).toBe(true);
    expect(scenarioOf(editor())).toEqual(saved);
    expect(currentGrid(editor())).not.toBeNull();
    expect(editor().forcesFrom).toBe("custom");
    expect(editor().placing).toBeNull();
    expect(editor().loadCount).toBe(loads + 1);
    expect(usePlannerStore.getState()).toMatchObject({ phase: OPENING, selected: null });
    expect(library().current).toMatchObject({ id, name: "Raid", description: "With terrain." });
    expect(hasUnsavedChanges()).toBe(false);
  });

  it("refuses an entry that is gone or damaged, keeping the scenario being edited", async () => {
    expect(await library().open("nope")).toBe(false);
    expect(library().notice?.kind).toBe("error");

    const storage = memoryStorage();
    setLibraryStorage(storage);
    await library().save();
    const id = library().current.id!;
    const got = (await storage.get(id))!;
    await storage.put({ ...got.entry, scenario: { ...got.entry.scenario, marginKm: -5 } }, null);
    library().newScenario();
    expect(await library().open(id)).toBe(false);
    expect(library().notice).toMatchObject({ kind: "error" });
    expect(library().notice!.text).toMatch(/marginKm/);
    expect(editor().units).toEqual([]);
  });

  it("opens the demo with forces that follow the target area, and a new scenario with none", () => {
    library().newScenario();
    expect(library().current).toMatchObject({ id: null, name: NEW_NAME });
    expect(editor().units).toEqual([]);
    expect(editor().sides.attacker.country).toBeNull();
    expect(hasUnsavedChanges()).toBe(false);

    library().openDemo();
    expect(library().current.name).toBe(DEMO_NAME);
    expect(editor().forcesFrom).toBe("demo");
    expect(scenarioOf(editor())).toEqual(scenarioOf(editorStart));
    expect(hasUnsavedChanges()).toBe(false);
  });
});

describe("library: managing entries", () => {
  it("duplicates an entry under a new id", async () => {
    library().setName("Raid");
    await library().save();
    await library().duplicate(library().current.id!);
    expect(library().entries.map((e) => e.name).sort()).toEqual(["Raid", "Raid (copy)"]);
    expect(library().highlight).not.toBe(library().current.id);
  });

  it("deletes an entry; the scenario being edited stays, with every change unsaved", async () => {
    await library().save();
    const id = library().current.id!;
    await library().remove(id);
    expect(library().entries).toEqual([]);
    expect(library().current.id).toBeNull();
    expect(hasUnsavedChanges()).toBe(true);
    expect(editor().units.length).toBeGreaterThan(0);
  });

  it("imports a file as a new entry, without opening it", async () => {
    drawAndBake();
    library().setName("Raid");
    const file = library().exportCurrent();
    expect(file.fileName).toBe("raid.whatifsim.json");
    library().newScenario();

    expect(await library().importFile(file.text)).toBe(true);
    expect(library().entries).toHaveLength(1);
    expect(library().entries[0]).toMatchObject({ name: "Raid", hasGrid: true });
    expect(library().current.name).toBe(NEW_NAME);

    expect(await library().importFile("{}")).toBe(false);
    expect(library().notice?.kind).toBe("error");
    expect(library().entries).toHaveLength(1);
  });

  it("exports a saved entry as the file it was saved as", async () => {
    drawAndBake();
    library().setName("Raid");
    await library().save();
    const scenario = scenarioOf(editor());
    const file = await library().exportEntry(library().current.id!);
    const decoded = decodeScenarioFile(file!.text);
    expect(decoded.ok && decoded.value.scenario).toEqual(scenario);
    expect(decoded.ok && decoded.value.grid).toEqual(currentGrid(editor()));
  });

  it("shows a storage failure as an error, without changing the scenario", async () => {
    setLibraryStorage({ ...memoryStorage(), put: () => Promise.reject(new Error("The disk is full.")) });
    expect(await library().save()).toBe(false);
    expect(library().notice).toEqual({ kind: "error", text: "The disk is full." });
    expect(library().current.id).toBeNull();
    expect(library().busy).toBe(false);
  });

  it("reports a browser that cannot store scenarios", async () => {
    setLibraryStorage({ ...memoryStorage(), list: () => Promise.reject(new Error("No IndexedDB.")) });
    await library().refresh();
    expect(library().status).toBe("unavailable");
  });
});

describe("stableStringify", () => {
  it("is the same whatever order the keys were written in", () => {
    expect(stableStringify({ b: 1, a: { d: [1, { y: 2, x: 1 }], c: null } })).toBe(stableStringify({ a: { c: null, d: [1, { x: 1, y: 2 }] }, b: 1 }));
  });
});

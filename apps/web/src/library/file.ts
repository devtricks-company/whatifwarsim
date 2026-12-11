import type { TheaterGrid } from "@whatifsim/geo";
import { ENGINE_VERSION } from "@whatifsim/sim";
import { z } from "zod";
import { SCENARIO_FORMAT, type Scenario } from "../scenario/types";
import { checkGrid, checkScenario, type Checked } from "./schema";

/** What every scenario file says it is, so other JSON is refused at once. */
const APP = "whatifsim";
const KIND = "scenario";

/** Biggest file accepted on import: a scenario with the largest baked grid is about 1 MB. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024;

/** A scenario with its name and description, as saved in the library or written to a file. */
export interface SavedScenario {
  name: string;
  description: string;
  /** When it was saved, ISO 8601. */
  savedAt: string;
  /** Version of the engine it was saved with (a later engine can give different runs). */
  engine: string;
  scenario: Scenario;
  /** The baked terrain it runs on, or null if it was saved before the theater was baked. */
  grid: TheaterGrid | null;
}

/** A scenario file: plain JSON, with the baked grid in it so every run of the file uses the same terrain. */
export interface ScenarioFile extends SavedScenario {
  app: typeof APP;
  kind: typeof KIND;
  format: number;
}

const Header = z.object({
  app: z.literal(APP),
  kind: z.literal(KIND),
  format: z.number().int().positive(),
  name: z.string().max(200),
  description: z.string().max(10_000).default(""),
  savedAt: z.string().max(100),
  engine: z.string().max(100).default("unknown"),
  scenario: z.unknown(),
  grid: z.unknown().optional(),
});

/** The text of a scenario file. */
export function encodeScenarioFile(saved: SavedScenario): string {
  const file: ScenarioFile = { app: APP, kind: KIND, format: SCENARIO_FORMAT, ...saved };
  return JSON.stringify(file);
}

/** A scenario file read back and checked; the reason it is refused, if it is. */
export function decodeScenarioFile(text: string): Checked<SavedScenario> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "This file is not JSON, so it is not a WhatIfSim scenario." };
  }
  const header = Header.safeParse(raw);
  if (!header.success) return { ok: false, error: "This file is not a WhatIfSim scenario." };
  const h = header.data;
  if (h.format > SCENARIO_FORMAT) {
    return { ok: false, error: `This scenario was saved by a newer version of WhatIfSim (format ${h.format}; this one reads format ${SCENARIO_FORMAT}).` };
  }
  return checkSaved({ name: h.name, description: h.description, savedAt: h.savedAt, engine: h.engine, scenario: h.scenario, grid: h.grid ?? null });
}

/** A saved scenario (from a file or the library) whose scenario and grid are checked; the first problem found, if any. */
export function checkSaved(saved: Omit<SavedScenario, "scenario" | "grid"> & { scenario: unknown; grid: unknown }): Checked<SavedScenario> {
  const scenario = checkScenario(saved.scenario);
  if (!scenario.ok) return { ok: false, error: `This scenario cannot be read: ${scenario.error}` };
  let grid: TheaterGrid | null = null;
  if (saved.grid !== null) {
    const checked = checkGrid(saved.grid);
    if (!checked.ok) return { ok: false, error: `This scenario's baked terrain cannot be read: ${checked.error}` };
    grid = checked.value;
  }
  return { ok: true, value: { ...saved, scenario: scenario.value, grid } };
}

/** A file name for a scenario: its name made safe for any file system, "scenario" if nothing is left. */
export function scenarioFileName(name: string): string {
  const base = name
    .normalize("NFKD")
    .replace(/[^\w\s-]+/g, "")
    .trim()
    .replace(/[\s_]+/g, "-")
    .replace(/-+/g, "-")
    .toLowerCase()
    .slice(0, 80);
  return `${base || "scenario"}.whatifsim.json`;
}

/** The engine version saved with a scenario saved now. */
export const CURRENT_ENGINE = ENGINE_VERSION;

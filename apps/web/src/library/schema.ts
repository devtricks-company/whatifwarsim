import type { TheaterGrid } from "@whatifsim/geo";
import { z } from "zod";
import { assumptionProblem, RECORD_KINDS, refKey } from "../assumptions/overrides";
import { entryLabel } from "../assumptions/labels";
import { MARGIN_KM } from "../editor/targetArea";
import { AI_DOCTRINES, unitTemplate } from "../run/simRules";
import { country } from "../scenario/countries";
import { SCENARIO_FORMAT, type Scenario } from "../scenario/types";

/*
 * The shape of a saved scenario and of a baked grid, checked whenever one is
 * read back (from a file or from the browser's library), so a damaged or
 * hand-edited file is refused with a reason instead of breaking the editor.
 */

// zod 4 numbers are always finite (no NaN or Infinity).
const finite = z.number();
const seconds = finite.nonnegative();
const id = z.string().min(1).max(200);
const name = z.string().max(200);

const GeoPoint = z.object({ lon: finite.min(-180).max(180), lat: finite.min(-90).max(90) });

const BBox = z
  .object({ west: finite.min(-180).max(180), south: finite.min(-90).max(90), east: finite.min(-180).max(180), north: finite.min(-90).max(90) })
  .refine((b) => b.west < b.east && b.south < b.north, "a box needs west < east and south < north");

const SideId = z.enum(["attacker", "defender"]);

const OrderSpec = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("move"), to: GeoPoint }),
  z.object({ kind: z.literal("attack"), target: id }),
  z.object({ kind: z.literal("patrol"), to: GeoPoint }),
  z.object({ kind: z.literal("layMines"), to: GeoPoint }),
  z.object({ kind: z.literal("land"), to: GeoPoint }),
  z.object({ kind: z.literal("embark"), ship: id }),
  z.object({ kind: z.literal("pickup"), troops: id }),
]);

const Availability = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("hHour") }),
  z.object({ kind: z.literal("ready"), at: seconds }),
  z.object({ kind: z.literal("arrives"), at: seconds }),
]);

const SideSetup = z.object({
  country: z.string().nullable(),
  controller: z.enum(["player", "computer"]),
  doctrine: z.string(),
});

const ScenarioUnit = z.object({
  id,
  side: SideId,
  name,
  template: z.string(),
  position: GeoPoint,
  airbase: id.nullable(),
  available: Availability,
  orders: z.array(OrderSpec),
  aboard: z.array(z.object({ id, name, template: z.string() })),
});

const PhaseStart = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("at"), at: seconds }),
  z.object({ kind: z.literal("phase"), phase: id, when: z.enum(["starts", "ends"]), delay: seconds }),
  z.object({ kind: z.literal("objectiveTaken"), objective: id, delay: seconds }),
]);

const ScenarioSchema = z.object({
  format: z.literal(SCENARIO_FORMAT),
  targetArea: BBox.nullable(),
  marginKm: finite.min(MARGIN_KM.min).max(MARGIN_KM.max),
  sides: z.object({ attacker: SideSetup, defender: SideSetup }),
  units: z.array(ScenarioUnit),
  airbases: z.array(z.object({ id, side: SideId, name, position: GeoPoint })),
  phases: z.array(z.object({ id, side: SideId, name, start: PhaseStart, tasks: z.array(z.object({ unit: id, orders: z.array(OrderSpec) })) })),
  objectives: z.array(z.object({ id, name, position: GeoPoint, radiusKm: finite.positive() })),
  victory: z.object({ needed: z.union([z.number().int().positive(), z.literal("all")]), holdFor: seconds, timeLimit: finite.positive() }),
  zones: z.object({ attacker: BBox, defender: BBox }),
  seed: z.number().int(),
  // Scenarios saved before assumptions could be changed have none.
  assumptions: z
    .array(z.object({ kind: z.enum(RECORD_KINDS), id, field: z.string().min(1), key: z.string().min(1).optional(), value: z.number() }))
    .default([]),
});

/** Largest grid side a bake makes is 300 cells; anything far beyond that is not one of ours. */
const MAX_GRID_CELLS = 1000 * 1000;

const GridSchema = z
  .object({
    bbox: BBox,
    cols: z.number().int().positive(),
    rows: z.number().int().positive(),
    cellSizeM: finite.positive(),
    elevation: z.array(finite),
    terrain: z.array(z.number().int().min(0).max(5)),
    road: z.array(z.union([z.literal(0), z.literal(1)])),
    attribution: z.array(z.string()),
  })
  .refine((g) => g.cols * g.rows <= MAX_GRID_CELLS, "the grid has too many cells")
  .refine(
    (g) => g.elevation.length === g.cols * g.rows && g.terrain.length === g.cols * g.rows && g.road.length === g.cols * g.rows,
    "the grid's elevation, terrain and road lists must each have cols × rows values",
  );

export type Checked<T> = { ok: true; value: T } | { ok: false; error: string };

/** A saved scenario, checked: its shape, then what it refers to (unit templates, countries, doctrines) and that its ids are unique. */
export function checkScenario(raw: unknown): Checked<Scenario> {
  const parsed = ScenarioSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: describeIssues(parsed.error, "scenario") };
  const scenario = parsed.data as Scenario;
  const issues = scenarioIssues(scenario);
  return issues.length > 0 ? { ok: false, error: issues.slice(0, 3).join(" ") } : { ok: true, value: scenario };
}

/** A baked grid, checked: its shape and that its lists fit its size. */
export function checkGrid(raw: unknown): Checked<TheaterGrid> {
  const parsed = GridSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: describeIssues(parsed.error, "grid") };
  return { ok: true, value: parsed.data as TheaterGrid };
}

/**
 * What a well-formed scenario refers to that this version of the app does
 * not have, or ids used twice: things the editor could not show or a run
 * could not build. Everything else that can be wrong (deploy zones,
 * inventories, plans) the Editor and Planner list as problems to fix.
 */
export function scenarioIssues(scenario: Scenario): string[] {
  const issues: string[] = [];
  for (const side of ["attacker", "defender"] as const) {
    const setup = scenario.sides[side];
    if (setup.country !== null && !country(setup.country)) issues.push(`The ${side}'s country "${setup.country}" is not one this app knows.`);
    if (!AI_DOCTRINES.some((d) => d.id === setup.doctrine)) issues.push(`The ${side}'s doctrine "${setup.doctrine}" is not one this app has.`);
  }
  const templates = new Set<string>();
  for (const u of scenario.units) for (const t of [u.template, ...u.aboard.map((a) => a.template)]) templates.add(t);
  for (const t of templates) if (!unitTemplate(t)) issues.push(`The unit template "${t}" is not one this app has.`);
  const twice = (kind: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const x of ids) {
      if (seen.has(x)) issues.push(`Two ${kind} have the id "${x}".`);
      seen.add(x);
    }
  };
  twice("units", scenario.units.flatMap((u) => [u.id, ...u.aboard.map((a) => a.id)]));
  twice("airbases", scenario.airbases.map((b) => b.id));
  twice("objectives", scenario.objectives.map((o) => o.id));
  twice("phases", scenario.phases.map((p) => p.id));
  const changed = new Set<string>();
  for (const a of scenario.assumptions) {
    const what = `"${entryLabel(a.kind, a.field, a.key)}" of ${a.kind} "${a.id}"`;
    if (changed.has(refKey(a))) issues.push(`The scenario changes ${what} twice.`);
    changed.add(refKey(a));
    const problem = assumptionProblem(a);
    if (problem) issues.push(`The scenario's value for ${what} cannot be used: ${problem}`);
  }
  return issues;
}

/** The first few problems zod found, as one sentence each: "scenario.units.2.position.lat: Too big: expected number to be <=90". */
function describeIssues(error: z.ZodError, root: string): string {
  return error.issues
    .slice(0, 3)
    .map((i) => `${[root, ...i.path.map(String)].join(".")}: ${i.message}.`)
    .join(" ");
}

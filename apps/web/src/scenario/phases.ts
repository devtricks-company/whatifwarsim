import type { GeoPoint, OrderSpec, PhaseStart, SideId } from "@whatifsim/sim";
import { formatHOffset } from "../run/format";
import { duration } from "../run/objectives";
import { allUnits, findUnit } from "./forces";
import type { Scenario, ScenarioObjective, ScenarioPhase, ScenarioUnit } from "./types";

/** What an order is called in lists. */
export const ORDER_NAMES: Record<OrderSpec["kind"], string> = {
  move: "move",
  attack: "attack",
  patrol: "patrol",
  layMines: "lay mines",
  land: "land troops",
  embark: "embark",
  pickup: "pick up troops",
};

/** "move, then patrol"; "hold" for no orders. */
export function ordersText(orders: readonly OrderSpec[]): string {
  return orders.length === 0 ? "hold" : orders.map((o) => ORDER_NAMES[o.kind]).join(", then ");
}

/** A side's phases, in plan order. */
export function phasesOf(phases: readonly ScenarioPhase[], side: SideId): ScenarioPhase[] {
  return phases.filter((p) => p.side === side);
}

/** Default start of a new phase: when the side's last phase ends, or H+1:00 for its first. */
function defaultStart(phases: readonly ScenarioPhase[], side: SideId): PhaseStart {
  const last = phasesOf(phases, side).at(-1);
  return last ? { kind: "phase", phase: last.id, when: "ends", delay: 0 } : { kind: "at", at: 3600 };
}

/** The phases with a new one for the side, last in its plan: "Phase N", with no orders yet. */
export function withNewPhase(phases: readonly ScenarioPhase[], side: SideId): ScenarioPhase[] {
  const prefix = side === "attacker" ? "a-phase" : "d-phase";
  const taken = new Set(phases.map((p) => p.id));
  const names = new Set(phasesOf(phases, side).map((p) => p.name));
  let n = 1;
  while (taken.has(`${prefix}-${n}`)) n++;
  let k = phasesOf(phases, side).length + 1;
  while (names.has(`Phase ${k}`)) k++;
  return [...phases, { id: `${prefix}-${n}`, side, name: `Phase ${k}`, start: defaultStart(phases, side), tasks: [] }];
}

export function withPhaseRenamed(phases: readonly ScenarioPhase[], id: string, name: string): ScenarioPhase[] {
  return phases.map((p) => (p.id === id ? { ...p, name } : p));
}

export function withPhaseStart(phases: readonly ScenarioPhase[], id: string, start: PhaseStart): ScenarioPhase[] {
  return phases.map((p) => (p.id === id ? { ...p, start } : p));
}

/** The phases without one; the phases that followed it start as it did (so a chain stays a chain). */
export function withPhaseRemoved(phases: readonly ScenarioPhase[], id: string): ScenarioPhase[] {
  const gone = phases.find((p) => p.id === id);
  if (!gone) return [...phases];
  return phases.filter((p) => p.id !== id).map((p) => (p.start.kind === "phase" && p.start.phase === id ? { ...p, start: gone.start } : p));
}

/** The phases with a unit's orders in one of them set (an empty list: hold where it is when the phase starts). */
export function withTaskOrders(phases: readonly ScenarioPhase[], phaseId: string, unit: string, orders: OrderSpec[]): ScenarioPhase[] {
  return phases.map((p) => {
    if (p.id !== phaseId) return p;
    const has = p.tasks.some((t) => t.unit === unit);
    return { ...p, tasks: has ? p.tasks.map((t) => (t.unit === unit ? { unit, orders } : t)) : [...p.tasks, { unit, orders }] };
  });
}

/** The phases without a unit's orders in one of them: the phase leaves it alone. */
export function withTaskRemoved(phases: readonly ScenarioPhase[], phaseId: string, unit: string): ScenarioPhase[] {
  return phases.map((p) => (p.id === phaseId ? { ...p, tasks: p.tasks.filter((t) => t.unit !== unit) } : p));
}

/** Orders that name another unit: the unit attacked, the ship boarded, the troops picked up. */
export function namedUnit(o: OrderSpec): string | null {
  return o.kind === "attack" ? o.target : o.kind === "embark" ? o.ship : o.kind === "pickup" ? o.troops : null;
}

/**
 * The phases fitted to the forces: tasks of units no longer in them (on the
 * map or aboard) dropped, and orders that name such a unit dropped. The same
 * array when nothing changes.
 */
export function prunePhases(phases: ScenarioPhase[], units: readonly ScenarioUnit[]): ScenarioPhase[] {
  const ids = new Set(allUnits(units).map((x) => x.unit.id));
  let changed = false;
  const pruned = phases.map((p) => {
    const tasks = p.tasks
      .filter((t) => ids.has(t.unit))
      .map((t) => {
        const orders = t.orders.filter((o) => {
          const named = namedUnit(o);
          return named === null || ids.has(named);
        });
        return orders.length === t.orders.length ? t : { ...t, orders };
      });
    if (tasks.length === p.tasks.length && tasks.every((t, i) => t === p.tasks[i])) return p;
    changed = true;
    return { ...p, tasks };
  });
  return changed ? pruned : phases;
}

/** The phases a phase can follow: those of its side listed before it. */
export function earlierPhases(phases: readonly ScenarioPhase[], id: string): ScenarioPhase[] {
  const at = phases.findIndex((p) => p.id === id);
  const side = phases[at]?.side;
  return phases.slice(0, Math.max(0, at)).filter((p) => p.side === side);
}

/** When a phase starts, in words: "at H+1:00", "when Phase 1 ends", "30 min after the attacker holds Objective A". */
export function startText(start: PhaseStart, phases: readonly ScenarioPhase[], objectives: readonly ScenarioObjective[]): string {
  if (start.kind === "at") return start.at === 0 ? "at H-hour" : `at ${formatHOffset(start.at)}`;
  const after = start.delay > 0 ? `${duration(start.delay)} after` : "when";
  if (start.kind === "phase") {
    const name = phases.find((p) => p.id === start.phase)?.name ?? "a removed phase";
    return start.delay > 0 ? `${after} ${name} ${start.when === "starts" ? "starts" : "ends"}` : `when ${name} ${start.when}`;
  }
  const name = objectives.find((o) => o.id === start.objective)?.name ?? "a removed objective";
  return `${after} the attacker holds ${name}`;
}

/** What has to be fixed in the plans before a run can start. */
export interface PlanProblem {
  side: SideId;
  phase: string;
  message: string;
}

/**
 * What stops the plans from running as they are: a phase that follows a
 * phase that is not before it in its side's plan (or no longer exists), or
 * waits for an objective that no longer exists, or gives orders to a unit
 * that is not its side's.
 */
export function planProblems(scenario: Pick<Scenario, "phases" | "units" | "objectives">): PlanProblem[] {
  const problems: PlanProblem[] = [];
  for (const p of scenario.phases) {
    const start = p.start;
    if (start.kind === "phase" && !earlierPhases(scenario.phases, p.id).some((e) => e.id === start.phase)) {
      problems.push({ side: p.side, phase: p.id, message: `${p.name} follows a phase that is not before it in the plan: choose when it starts.` });
    }
    if (start.kind === "objectiveTaken" && !scenario.objectives.some((o) => o.id === start.objective)) {
      problems.push({ side: p.side, phase: p.id, message: `${p.name} waits for an objective that no longer exists: choose when it starts.` });
    }
    for (const t of p.tasks) {
      const found = findUnit(scenario.units, t.unit);
      if (!found || found.side !== p.side) problems.push({ side: p.side, phase: p.id, message: `${p.name} gives orders to a unit that is not the ${p.side}'s.` });
    }
  }
  return problems;
}

/** One leg of a unit's plan, to draw: from where its earlier orders leave it to where this order takes it. */
export interface PlannedLeg {
  unit: string;
  side: SideId;
  /** "opening" for its opening orders, else the phase's id. */
  phase: string;
  kind: OrderSpec["kind"];
  from: GeoPoint;
  to: GeoPoint;
}

/**
 * The legs of every unit's plan, in plan order: its opening orders from where
 * it starts, then each phase's from where the orders before leave it. Orders
 * that name a unit go to where that unit's plan has taken it so far.
 */
export function plannedLegs(scenario: Pick<Scenario, "units" | "phases">): PlannedLeg[] {
  const at = new Map<string, GeoPoint>();
  const side = new Map<string, SideId>();
  for (const { unit, side: s, carrier } of allUnits(scenario.units)) {
    side.set(unit.id, s);
    at.set(unit.id, carrier ? carrier.position : (unit as ScenarioUnit).position);
  }
  const legs: PlannedLeg[] = [];
  const follow = (unit: string, phase: string, orders: readonly OrderSpec[]) => {
    for (const o of orders) {
      const from = at.get(unit);
      const named = namedUnit(o);
      const to = named !== null ? at.get(named) : o.kind === "move" || o.kind === "patrol" || o.kind === "layMines" || o.kind === "land" ? o.to : undefined;
      if (!from || !to) continue;
      legs.push({ unit, side: side.get(unit)!, phase, kind: o.kind, from, to });
      at.set(unit, to);
    }
  };
  for (const u of scenario.units) follow(u.id, "opening", u.orders);
  for (const p of scenario.phases) for (const t of p.tasks) follow(t.unit, p.id, t.orders);
  return legs;
}

import { SIDES, type OrderSpec, type PhaseStart } from "@whatifsim/sim";
import { formatHOffset } from "../run/format";
import { doctrineFor } from "../run/simRules";
import { SIDE_ROLE, sideLabel } from "../scenario/countries";
import { allUnits, unitKind } from "../scenario/forces";
import { earlierPhases, ordersText, phasesOf, startText } from "../scenario/phases";
import type { ScenarioObjective, ScenarioPhase } from "../scenario/types";
import { OPENING, usePlannerStore } from "../state/plannerStore";
import { usePlanProblems, useScenarioStore } from "../state/scenarioStore";

/**
 * The Planner: each side's plan, its units' opening orders (at H-hour, or on
 * arrival) and then its phases, each started at a set time or when something
 * happens, giving orders to some of the side's units. Orders are given on the
 * globe (see globe/PlanTool.tsx) to the phase being planned.
 */
export function PlannerPanel() {
  return (
    <>
      <h1>Operation planner</h1>
      <p>
        Plan each side&apos;s operation: its units&apos; opening orders, then phases that start at a set time or when something happens (another phase starting
        or ending, the attacker taking an objective), each giving new orders to some of its units.
      </p>
      <PlannerStatus />
      <SidePicker />
      <Timeline />
      <PhaseList />
      <UnitList />
    </>
  );
}

/** What a click did, or why it did nothing, and what the plan needs fixing. Stays in view at the top of the panel. */
function PlannerStatus() {
  const notice = usePlannerStore((s) => s.notice);
  const problems = usePlanProblems();
  return (
    <div className="forces-status">
      {notice && (
        <p className="warning" role="status">
          {notice}
        </p>
      )}
      {problems.length > 0 && (
        <div role="alert">
          <p className="error">Fix these before a run can start:</p>
          <ul className="problems">
            {problems.map((p, i) => (
              <li key={i}>{p.message}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function SidePicker() {
  const side = usePlannerStore((s) => s.side);
  const sides = useScenarioStore((s) => s.sides);
  const { setSide } = usePlannerStore.getState();
  return (
    <section aria-label="Side">
      <h2>Side</h2>
      <div className="choices two" role="group" aria-label="Whose plan to show">
        {SIDES.map((s) => (
          <button key={s} type="button" className="choice" aria-pressed={side === s} onClick={() => setSide(s)}>
            {sideLabel(s, sides[s])}
          </button>
        ))}
      </div>
      {sides[side].controller === "computer" && (
        <p className="hint">
          The computer plays the {SIDE_ROLE[side].toLowerCase()} ({doctrineFor(side, sides[side].doctrine).name}): the plan still gives the orders below,
          and the computer gives its own to units with none left, or to pull back units that chase too far.
        </p>
      )}
    </section>
  );
}

/**
 * The plan against the clock: H-hour, the phases with a set time, and the
 * time limit; phases started by something else follow below, after what
 * starts them.
 */
function Timeline() {
  const side = usePlannerStore((s) => s.side);
  const phases = useScenarioStore((s) => s.phases);
  const objectives = useScenarioStore((s) => s.objectives);
  const victory = useScenarioStore((s) => s.victory);
  const own = phasesOf(phases, side);
  const timed = own.filter((p): p is ScenarioPhase & { start: { kind: "at"; at: number } } => p.start.kind === "at");
  const limit = objectives.length > 0 ? victory.timeLimit : null;
  const end = Math.max(limit ?? 0, ...timed.map((p) => p.start.at + 3600), 6 * 3600);
  const at = (t: number) => `${(100 * t) / end}%`;
  const triggered = own.filter((p) => p.start.kind !== "at");
  return (
    <section aria-label="Timeline">
      <h2>Timeline</h2>
      <div className="timeline" role="img" aria-label={`Opening orders at H-hour${timed.map((p) => `, ${p.name} at ${formatHOffset(p.start.at)}`).join("")}`}>
        <div className="track" />
        <span className="mark opening" style={{ left: at(0) }} title="Opening orders at H-hour">
          <span className="tick" />
          <span className="name">H-hour</span>
        </span>
        {timed.map((p, i) => (
          <span key={p.id} className={`mark ${i % 2 === 0 ? "below" : ""}`} style={{ left: at(p.start.at) }} title={`${p.name} at ${formatHOffset(p.start.at)}`}>
            <span className="tick" />
            <span className="name">{p.name}</span>
          </span>
        ))}
        {limit !== null && (
          <span className="mark limit" style={{ left: at(limit) }} title={`The defender wins at ${formatHOffset(limit)} unless the attacker has won`}>
            <span className="tick" />
            <span className="name">Time limit</span>
          </span>
        )}
        <span className="axis-end">{formatHOffset(end)}</span>
      </div>
      {triggered.length > 0 && (
        <ul className="triggered">
          {triggered.map((p) => (
            <li key={p.id}>
              <strong>{p.name}</strong> {startText(p.start, phases, objectives)}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function PhaseList() {
  const side = usePlannerStore((s) => s.side);
  const active = usePlannerStore((s) => s.phase);
  const phases = useScenarioStore((s) => s.phases);
  const units = useScenarioStore((s) => s.units);
  const { addPhase } = useScenarioStore.getState();
  const { setPhase } = usePlannerStore.getState();
  const opening = units.filter((u) => u.side === side && u.orders.length > 0);
  return (
    <section aria-label="Phases">
      <h2>Phases</h2>
      <p className="hint">
        Pick the phase to plan, select a unit (left-click it on the globe, or in the list below), then right-click on the globe to give it orders: a point
        to move to (a flight patrols there), a landing ship of its side to embark, troops for transport helicopters to pick up. Shift + right-click adds a
        stop; Alt + right-click lays mines. Lines show where each order goes, not the route: in a run, units follow roads and terrain.
      </p>
      <ol className="phases">
        <li className={`phase ${active === OPENING ? "active" : ""}`}>
          <div className="phase-head">
            <button type="button" className="phase-pick" aria-pressed={active === OPENING} onClick={() => setPhase(OPENING)}>
              Opening orders
            </button>
            <span className="when">at H-hour, or on arrival</span>
          </div>
          <TaskList phase={OPENING} tasks={opening.map((u) => ({ unit: u.id, orders: u.orders }))} />
        </li>
        {phasesOf(phases, side).map((p) => (
          <PhaseCard key={p.id} phase={p} active={active === p.id} />
        ))}
      </ol>
      <button type="button" className="btn" onClick={() => setPhase(addPhase(side))}>
        Add a phase
      </button>
    </section>
  );
}

function PhaseCard({ phase, active }: { phase: ScenarioPhase; active: boolean }) {
  const { renamePhase, removePhase } = useScenarioStore.getState();
  const { setPhase } = usePlannerStore.getState();
  return (
    <li className={`phase ${active ? "active" : ""}`}>
      <div className="phase-head">
        <button type="button" className="phase-pick" aria-pressed={active} onClick={() => setPhase(phase.id)} aria-label={`Plan ${phase.name}`}>
          ▸
        </button>
        <input
          className="phase-name"
          value={phase.name}
          aria-label="Phase name"
          maxLength={40}
          onFocus={() => setPhase(phase.id)}
          onChange={(e) => renamePhase(phase.id, e.target.value)}
          onBlur={(e) => {
            if (e.target.value.trim() === "") renamePhase(phase.id, "Unnamed phase");
          }}
        />
        <button
          type="button"
          className="link"
          title="The phases that follow it start as it did"
          onClick={() => {
            removePhase(phase.id);
            if (active) setPhase(OPENING);
          }}
        >
          Remove
        </button>
      </div>
      <StartEditor phase={phase} />
      <TaskList phase={phase.id} tasks={phase.tasks} />
    </li>
  );
}

const DEFAULT_AT_S = 3600;
const MAX_HOURS = 336;

/** When a phase starts: a set time, after another phase of the side (listed before it), or when the attacker holds an objective. */
function StartEditor({ phase }: { phase: ScenarioPhase }) {
  const phases = useScenarioStore((s) => s.phases);
  const objectives = useScenarioStore((s) => s.objectives);
  const { setPhaseStart } = useScenarioStore.getState();
  const before = earlierPhases(phases, phase.id);
  const start = phase.start;
  const set = (s: PhaseStart) => setPhaseStart(phase.id, s);
  const delay = start.kind === "at" ? 0 : start.delay;
  const setDelay = (minutes: number) => {
    if (start.kind === "at" || !Number.isFinite(minutes)) return;
    set({ ...start, delay: Math.min(MAX_HOURS * 60, Math.max(0, Math.round(minutes))) * 60 });
  };
  return (
    <div className="timing">
      <select
        aria-label={`When ${phase.name} starts`}
        value={start.kind}
        onChange={(e) => {
          const kind = e.target.value as PhaseStart["kind"];
          if (kind === "at") set({ kind: "at", at: DEFAULT_AT_S });
          else if (kind === "phase") set({ kind: "phase", phase: before.at(-1)!.id, when: "ends", delay: 0 });
          else set({ kind: "objectiveTaken", objective: objectives[0]!.id, delay: 0 });
        }}
      >
        <option value="at">At a set time</option>
        <option value="phase" disabled={before.length === 0}>
          After another phase
        </option>
        <option value="objectiveTaken" disabled={objectives.length === 0}>
          When the attacker holds an objective
        </option>
      </select>
      {start.kind === "at" && <HourMinutes seconds={start.at} label={phase.name} onChange={(at) => set({ kind: "at", at })} />}
      {start.kind === "phase" && (
        <span className="time">
          <select aria-label="The phase it follows" value={start.phase} onChange={(e) => set({ ...start, phase: e.target.value })}>
            {!before.some((p) => p.id === start.phase) && <option value={start.phase}>(a phase not before it)</option>}
            {before.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <select aria-label="Starts or ends" value={start.when} onChange={(e) => set({ ...start, when: e.target.value as "starts" | "ends" })}>
            <option value="ends">ends</option>
            <option value="starts">starts</option>
          </select>
        </span>
      )}
      {start.kind === "objectiveTaken" && (
        <span className="time">
          <select aria-label="The objective" value={start.objective} onChange={(e) => set({ ...start, objective: e.target.value })}>
            {!objectives.some((o) => o.id === start.objective) && <option value={start.objective}>(a removed objective)</option>}
            {objectives.map((o: ScenarioObjective) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        </span>
      )}
      {start.kind !== "at" && (
        <span className="time">
          then wait
          <input type="number" min={0} step={5} value={Math.round(delay / 60)} aria-label="Minutes to wait" onChange={(e) => setDelay(e.target.valueAsNumber)} />
          min
        </span>
      )}
      <p className="hint">Starts {startText(start, phases, objectives)}.</p>
    </div>
  );
}

function HourMinutes({ seconds, label, onChange }: { seconds: number; label: string; onChange: (seconds: number) => void }) {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  const set = (h: number, m: number) => {
    if (!Number.isFinite(h) || !Number.isFinite(m)) return;
    onChange(Math.min(MAX_HOURS, Math.max(0, Math.floor(h))) * 3600 + Math.min(59, Math.max(0, Math.floor(m))) * 60);
  };
  return (
    <span className="time">
      at H+
      <input type="number" min={0} max={MAX_HOURS} value={hours} aria-label={`Hours after H-hour that ${label} starts`} onChange={(e) => set(e.target.valueAsNumber, minutes)} />
      h
      <input type="number" min={0} max={59} step={5} value={minutes} aria-label="Minutes" onChange={(e) => set(hours, e.target.valueAsNumber)} />
      min
    </span>
  );
}

/** The units a phase gives orders to, and what orders. */
function TaskList({ phase, tasks }: { phase: string; tasks: { unit: string; orders: OrderSpec[] }[] }) {
  const units = useScenarioStore((s) => s.units);
  const selected = usePlannerStore((s) => s.selected);
  const { select, setPhase } = usePlannerStore.getState();
  const { removeFromPhase } = useScenarioStore.getState();
  const names = new Map(allUnits(units).map((x) => [x.unit.id, x.unit.name]));
  if (tasks.length === 0) return <p className="hint tasks-empty">No orders yet.</p>;
  return (
    <ul className="force-list tasks">
      {tasks.map((t) => (
        <li key={t.unit} className={t.unit === selected ? "selected" : ""}>
          <div className="force-row">
            <button
              type="button"
              className="task-unit"
              onClick={() => {
                setPhase(phase);
                select(t.unit);
              }}
            >
              {names.get(t.unit) ?? t.unit}
              <span className="template">{ordersText(t.orders)}</span>
            </button>
            <span className="row-actions">
              <button type="button" className="link" onClick={() => removeFromPhase(phase, t.unit)} title={phase === OPENING ? "It waits for orders at H-hour" : "The phase leaves it alone"}>
                {phase === OPENING ? "Clear" : "Remove"}
              </button>
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

/** The side's units: select one to give it orders, and see its orders in the phase being planned. */
function UnitList() {
  const side = usePlannerStore((s) => s.side);
  const phase = usePlannerStore((s) => s.phase);
  const selected = usePlannerStore((s) => s.selected);
  const units = useScenarioStore((s) => s.units);
  const phases = useScenarioStore((s) => s.phases);
  const { select } = usePlannerStore.getState();
  const { setPlanOrders } = useScenarioStore.getState();
  const own = allUnits(units).filter((x) => x.side === side && unitKind(x.unit.template) !== "installation");
  const phaseName = phase === OPENING ? "opening orders" : (phases.find((p) => p.id === phase)?.name ?? "");
  const ordersIn = (id: string): OrderSpec[] | null =>
    phase === OPENING ? (units.find((u) => u.id === id)?.orders ?? null) : (phases.find((p) => p.id === phase)?.tasks.find((t) => t.unit === id)?.orders ?? null);
  return (
    <section aria-label="Units">
      <h2>Units</h2>
      <p className="hint">Orders shown are the unit&apos;s {phaseName}. Fixed installations (depots, naval bases) take no orders.</p>
      <ul className="force-list unit-picks">
        {own.map(({ unit, carrier }) => {
          const orders = ordersIn(unit.id);
          const isSelected = unit.id === selected;
          return (
            <li key={unit.id} className={isSelected ? "selected" : ""}>
              <div className={`force-row ${carrier ? "aboard" : ""}`}>
                <button type="button" className="task-unit" aria-pressed={isSelected} onClick={() => select(isSelected ? null : unit.id)}>
                  {unit.name}
                  <span className="template">
                    {carrier ? `aboard ${carrier.name} · ` : ""}
                    {phase === OPENING ? (orders && orders.length > 0 ? ordersText(orders) : "no orders") : orders === null ? "not in this phase" : ordersText(orders)}
                  </span>
                </button>
                {isSelected && phase !== OPENING && (
                  <span className="row-actions">
                    <button type="button" className="link" title="Stop and hold where it is when the phase starts" onClick={() => setPlanOrders(phase, unit.id, [])}>
                      Hold
                    </button>
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

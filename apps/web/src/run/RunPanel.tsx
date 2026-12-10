import { useEffect } from "react";
import { unitIndex } from "../globe/UnitLayer";
import { useRunStore, type ViewMode } from "../state/runStore";
import { currentGrid, useScenarioStore } from "../state/scenarioStore";
import { createDemoWorld } from "./demoScenario";
import { describeEvent } from "./describeEvent";
import { eventInView, nameInView } from "./fogView";
import { formatSensors } from "./sensorView";
import { formatLatLon, formatMobility, formatSimTime } from "./format";
import { PLATFORM_PROFILES, SIM_RULES } from "./simRules";
import { simClient } from "./simClient";
import { TimeControls } from "./TimeControls";

export function RunPanel() {
  const hasRun = useRunStore((s) => s.snapshot !== null);
  const error = useRunStore((s) => s.error);
  const notice = useRunStore((s) => s.notice);
  const runHasTheater = useRunStore((s) => s.theater !== null);
  const targetArea = useScenarioStore((s) => s.targetArea);
  const gridReady = useScenarioStore((s) => currentGrid(s) !== null);
  useSpaceToPlay();

  const start = () => {
    const grid = currentGrid(useScenarioStore.getState());
    simClient.start(createDemoWorld({ grid, ...SIM_RULES }, targetArea ?? undefined), grid, SIM_RULES);
  };

  return (
    <>
      <h1>Live run</h1>
      <p>Watch the operation play out at sped-up time. Pause at any moment; the outcome does not depend on speed or pauses.</p>
      <button type="button" className="btn" onClick={start}>
        {hasRun ? "Restart demo run" : "Start demo run"}
      </button>
      <p className="hint">
        Demo units only{targetArea ? ", placed in your target area" : " (draw a target area in the Editor to place them there)"}. Real forces arrive with the
        full editor in milestone 4.
      </p>
      {(hasRun ? !runHasTheater : !gridReady) && (
        <p className="warning">
          {hasRun ? "This run has" : "There is"} no baked theater, so units move in straight lines at their open-ground rate. Bake the theater in the Editor
          for routes that follow roads and terrain.
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <TimeControls />
      {hasRun && <ViewPicker />}
      {hasRun && <Losses />}
      {hasRun && <SelectedUnit />}
      {notice && (
        <p className="warning" role="status">
          {notice}
        </p>
      )}
      <EventLog />
    </>
  );
}

const VIEWS: { id: ViewMode; label: string; title: string }[] = [
  { id: "all", label: "Everything", title: "Spectator: every unit of both sides" },
  { id: "attacker", label: "Attacker", title: "Only what the attacker knows: its own units and the enemy units it has spotted" },
  { id: "defender", label: "Defender", title: "Only what the defender knows: its own units and the enemy units it has spotted" },
];

/** Whose eyes to watch through: spectator, or one side under fog of war. */
function ViewPicker() {
  const view = useRunStore((s) => s.view);
  const contacts = useRunStore((s) => (s.view === "all" ? null : s.snapshot?.contacts[s.view]));
  const inSight = contacts?.filter((c) => c.inSight).length ?? 0;
  return (
    <section aria-label="View">
      <h2>View</h2>
      <div className="choices" role="group" aria-label="Show the map as seen by">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" className="choice" aria-pressed={v.id === view} title={v.title} onClick={() => useRunStore.getState().setView(v.id)}>
            {v.label}
          </button>
        ))}
      </div>
      {contacts ? (
        <p className="hint">
          Enemy units in sight: {inSight}. Known only by last position: {contacts.length - inSight}. Units look around every{" "}
          {SIM_RULES.detection.scanSeconds} s; a lost contact is forgotten after {Math.round(SIM_RULES.detection.memorySeconds / 60)} min.
        </p>
      ) : (
        <p className="hint">Showing both sides. Pick a side to see only what it knows.</p>
      )}
    </section>
  );
}

/** Orders of the selected unit, or how to select one. */
function SelectedUnit() {
  const unit = useRunStore((s) => (s.snapshot && s.selectedUnitId ? unitIndex(s.snapshot).get(s.selectedUnitId) : undefined));
  const known = useRunStore((s) => s.knownUnits);
  const view = useRunStore((s) => s.view);
  if (!unit) {
    return (
      <section aria-label="Orders">
        <h2>Orders</h2>
        <p className="hint">
          Click a unit on the globe to select it. Then right-click the map to send it there, or right-click an enemy unit your side has spotted to
          attack it; Shift + right-click adds the order after the current ones. Orders can be given while paused (at H-hour this is your plan) or while
          the run plays. Units fire on their own at any enemy their side sees in range.
        </p>
      </section>
    );
  }
  const hold = () => simClient.command({ kind: "setOrders", unit: unit.id, orders: [] });
  const targetName = (id: string | null) => {
    const t = id ? known[id] : undefined;
    return t ? nameInView(view, t) : "an enemy unit";
  };
  return (
    <section aria-label="Selected unit">
      <h2>{unit.name}</h2>
      <dl className="facts">
        <dt>Side</dt>
        <dd>{unit.side === "attacker" ? "Attacker" : "Defender"}</dd>
        <dt>Moves</dt>
        <dd>{formatMobility(unit.mobility, unit.maxSpeedKph)}</dd>
        <dt>Sees</dt>
        <dd>{formatSensors(unit)}</dd>
        {unit.elements.length > 0 && (
          <>
            <dt>Strength</dt>
            <dd>
              {Math.round(unit.strength * 100)}%
              {unit.elements.map((e) => (
                <div key={e.platform} className="element">
                  {e.name}: {e.count} of {e.initial}
                </div>
              ))}
            </dd>
          </>
        )}
      </dl>
      {unit.broken && <p className="warning">No longer combat effective: it has halted and will not attack or fire. Order it to move to pull it back out of range.</p>}
      {!unit.broken && unit.suppression >= 0.25 && (
        <p className="warning">Suppressed ({Math.round(unit.suppression * 100)}%): incoming fire is slowing its own fire.</p>
      )}
      {unit.orders.length === 0 ? (
        <p>Holding position.</p>
      ) : (
        <ol className="order-list">
          {unit.orders.map((o, k) => (
            <li key={o.id}>
              {o.kind === "attack" ? (
                <>
                  Attack {targetName(o.target)}
                  {k === 0 && <span className="order-state"> {o.engaged ? "engaging" : "closing in"}</span>}
                </>
              ) : (
                <>
                  Move to <span className="mono">{formatLatLon(o.to)}</span>
                  {k === 0 && o.next > 0 && <span className="order-state"> under way</span>}
                </>
              )}
              {o.blocked && <div className="warning">Cannot be reached: the unit goes to the closest point it can reach.</div>}
            </li>
          ))}
        </ol>
      )}
      <div className="row">
        <button type="button" className="btn" disabled={unit.orders.length === 0} onClick={hold} title="Stop and clear all orders">
          Hold
        </button>
        <button type="button" className="btn" onClick={() => useRunStore.getState().selectUnit(null)} title="Deselect (Esc)">
          Done
        </button>
      </div>
      <p className="hint">
        Right-click: new destination, or attack an enemy unit. Shift + right-click: add after the current orders. Esc: deselect. The dashed ring is the
        furthest it can spot a large target in the open; cover, smaller targets and hills bring that in.
      </p>
    </section>
  );
}

/** Platforms lost so far: both sides for the spectator; in one side's view only its own (it cannot count the enemy's). */
function Losses() {
  const losses = useRunStore((s) => s.losses);
  const view = useRunStore((s) => s.view);
  const sides = view === "all" ? (["attacker", "defender"] as const) : [view];
  const rows = sides.map((side) => ({ side, entries: Object.entries(losses[side]) }));
  if (rows.every((r) => r.entries.length === 0)) return null;
  return (
    <section aria-label="Losses">
      <h2>Losses</h2>
      <dl className="facts">
        {rows.map((r) => (
          <div key={r.side} className="contents">
            <dt>{r.side === "attacker" ? "Attacker" : "Defender"}</dt>
            <dd>{r.entries.length === 0 ? "None" : r.entries.map(([id, n]) => `${n} × ${platformName(id)}`).join(", ")}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function platformName(id: string): string {
  return PLATFORM_PROFILES.get(id)?.name ?? id;
}

function EventLog() {
  const allEvents = useRunStore((s) => s.log);
  const known = useRunStore((s) => s.knownUnits);
  const view = useRunStore((s) => s.view);
  const log = view === "all" ? allEvents : allEvents.filter((e) => eventInView(e, view, (id) => known[String(id)]?.side));
  if (allEvents.length === 0) return null;
  const nameOf = (id: unknown) => {
    const u = known[String(id)];
    return u ? nameInView(view, u) : String(id);
  };
  // A side's log does not name the enemy unit that fired on it: it may never have been seen.
  const shooterKnown = (id: unknown) => view === "all" || known[String(id)]?.side === view;
  return (
    <section aria-label="Event log">
      <h2>Events</h2>
      {log.length === 0 && <p className="hint">Nothing yet that this side knows about.</p>}
      <ol className="event-log">
        {log
          .slice(-50)
          .reverse()
          .map((e, i) => (
            <li key={`${e.tick}-${log.length - i}`}>
              <span className="mono">{formatSimTime(e.time)}</span> {describeEvent(e, nameOf, platformName, shooterKnown)}
            </li>
          ))}
      </ol>
    </section>
  );
}

/** Space toggles play/pause while the Run stage is open (ignored while typing or on a focused button). */
function useSpaceToPlay(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space" || e.repeat) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, button, [contenteditable]")) return;
      const snapshot = useRunStore.getState().snapshot;
      if (!snapshot) return;
      e.preventDefault();
      if (snapshot.running) simClient.pause();
      else simClient.play();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

import { horizonM, SIDES, type FlightState } from "@whatifsim/sim";
import { Fragment, useEffect } from "react";
import { unitIndex } from "../globe/UnitLayer";
import { useAppStore } from "../state/appStore";
import { useLibraryStore } from "../state/libraryStore";
import { useRunStore, type ViewMode } from "../state/runStore";
import { rulesFor } from "../assumptions/overrides";
import { buildWorld } from "../scenario/buildWorld";
import { SIDE_ROLE, sideLabel } from "../scenario/countries";
import { currentGrid, scenarioOf, useForceProblems, usePlanProblems, useScenarioStore } from "../state/scenarioStore";
import { describeEvent } from "./describeEvent";
import { atBase, flightStatusText, formatDuration, formatStores } from "./flights";
import { eventInView, nameInView } from "./fogView";
import { formatSensors } from "./sensorView";
import { formatHOffset, formatLatLon, formatMissiles, formatMobility, formatSimTime } from "./format";
import { holderText, outcomeText, victoryProgress } from "./objectives";
import { formatCargo, formatFuel, isFixed, resupplyText } from "./supply";
import { AI_DOCTRINES, PLATFORM_PROFILES, WEAPONS } from "./simRules";
import { simClient } from "./simClient";
import { TimeControls } from "./TimeControls";
import type { PhaseView } from "../workers/protocol";

export function RunPanel() {
  const hasRun = useRunStore((s) => s.snapshot !== null);
  const error = useRunStore((s) => s.error);
  const notice = useRunStore((s) => s.notice);
  const runHasTheater = useRunStore((s) => s.theater !== null);
  const targetArea = useScenarioStore((s) => s.targetArea);
  const gridReady = useScenarioStore((s) => currentGrid(s) !== null);
  const problems = useForceProblems().length;
  const planProblems = usePlanProblems().length;
  useSpaceToPlay();

  const start = () => {
    const scenario = useScenarioStore.getState();
    const grid = currentGrid(scenario);
    const title = useLibraryStore.getState().current.name.trim();
    // The data's rules, with the scenario's assumptions changed.
    const rules = rulesFor(scenario.assumptions);
    simClient.start(buildWorld(scenarioOf(scenario), { grid, ...rules.sim }, rules), grid, {
      sides: scenario.sides,
      airbases: scenario.airbases,
      title,
      assumptions: scenario.assumptions,
      rules,
    });
  };

  return (
    <>
      <h1>Live run</h1>
      <p>Watch the operation play out at sped-up time. Pause at any moment; the outcome does not depend on speed or pauses.</p>
      <button type="button" className="btn" onClick={start} disabled={problems + planProblems > 0}>
        {hasRun ? "Restart run" : "Start run"}
      </button>
      <p className="hint">
        Sides and forces come from the Editor{targetArea ? "" : ": central Crete until you draw a target area there"}, and the plans from the Planner.
      </p>
      {problems > 0 && (
        <p className="warning">
          The forces have {problems === 1 ? "a problem" : `${problems} problems`} to fix in the Editor before a run can start.
        </p>
      )}
      {planProblems > 0 && (
        <p className="warning">
          The plans have {planProblems === 1 ? "a problem" : `${planProblems} problems`} to fix in the Planner before a run can start.
        </p>
      )}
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
      {hasRun && <Objectives />}
      {hasRun && <Phases />}
      {hasRun && <Sides />}
      {hasRun && <ViewPicker />}
      {hasRun && <Losses />}
      {hasRun && <Flights />}
      {hasRun && <Reinforcements />}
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

/** "Deliberate attack. The force advances …": the doctrine the computer plays a side by, from its name. */
function doctrineSummary(name: string): string {
  const d = AI_DOCTRINES.find((x) => x.name === name);
  return d ? `${d.name}. ${d.summary}` : name;
}

/** Who plays each side; either side can be handed to the computer and taken back at any time. */
function Sides() {
  const ai = useRunStore((s) => s.snapshot?.ai);
  const sides = useRunStore((s) => s.sides);
  // The doctrines the run was built with (the scenario's assumptions applied).
  const rules = useRunStore((s) => s.rules);
  return (
    <section aria-label="Sides">
      <h2>Sides</h2>
      <dl className="facts">
        {SIDES.map((side) => (
          <Fragment key={side}>
            <dt>{sideLabel(side, sides[side])}</dt>
            <dd>{ai?.[side] ? `The computer (${ai[side]})` : "You"}</dd>
          </Fragment>
        ))}
      </dl>
      <div className="row">
        {SIDES.map((side) => {
          const byComputer = Boolean(ai?.[side]);
          const role = SIDE_ROLE[side].toLowerCase();
          const doctrine = rules.doctrine(side, sides[side].doctrine);
          return (
            <button
              key={side}
              type="button"
              className="btn"
              onClick={() => simClient.command(byComputer ? { kind: "setAi", side, enabled: false } : { kind: "setAi", side, enabled: true, doctrine: doctrine.model })}
              title={byComputer ? `Give the ${role}'s orders yourself from now on` : `Let the computer give the ${role}'s orders from now on (${doctrine.name})`}
            >
              {byComputer ? `Take over the ${role}` : `Hand the ${role} to the computer`}
            </button>
          );
        })}
      </div>
      {ai && SIDES.some((side) => ai[side]) && (
        <div className="hint">
          {SIDES.filter((side) => ai[side]).map((side) => (
            <p key={side}>
              {SIDE_ROLE[side]}: {doctrineSummary(ai[side]!)}
            </p>
          ))}
          <p>
            Either way, broken units fall back to a depot, supply units are sent to units running short, and artillery and air defence fire from where they
            stand. The computer knows only what its side has spotted, and gives orders only to units that have none left, so the plan&apos;s phases still
            apply.
          </p>
        </div>
      )}
    </section>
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
  const detection = useRunStore((s) => s.rules.sim.detection);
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
          {detection.scanSeconds} s; a lost contact is forgotten after {Math.round(detection.memorySeconds / 60)} min.
        </p>
      ) : (
        <p className="hint">Showing both sides. Pick a side to see only what it knows.</p>
      )}
    </section>
  );
}

/**
 * The flights the view may command (both sides' for the spectator), with
 * where each is in its sortie. Flights on the ground are not drawn on the
 * globe, so this is where to pick one.
 */
function Flights() {
  const view = useRunStore((s) => s.view);
  const selectedId = useRunStore((s) => s.selectedUnitId);
  const units = useRunStore((s) => s.snapshot?.units);
  const flights = units?.filter((u) => u.flight && (view === "all" || u.side === view)) ?? [];
  if (flights.length === 0) return null;
  return (
    <section aria-label="Air">
      <h2>Air</h2>
      <ul className="flight-list">
        {flights.map((u) => (
          <li key={u.id}>
            <button
              type="button"
              className="flight"
              aria-pressed={u.id === selectedId}
              onClick={() => useRunStore.getState().selectUnit(u.id === selectedId ? null : u.id)}
            >
              {u.name} {Math.round(u.strength * 100)}%<span className="status">{flightStatusText(u)}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * Who holds each objective and where the attacker stands, or how the run was
 * decided. Both sides know where the objectives are and who holds them.
 */
function Objectives() {
  const objectives = useRunStore((s) => s.snapshot?.objectives);
  const victory = useRunStore((s) => s.snapshot?.victory ?? null);
  const time = useRunStore((s) => s.snapshot?.time ?? 0);
  const setStage = useAppStore((s) => s.setStage);
  const setReportView = useAppStore((s) => s.setReportView);
  if (!objectives || objectives.length === 0) return null;
  return (
    <section aria-label="Objectives">
      <h2>Objectives</h2>
      {victory?.outcome && (
        <>
          <p className={`outcome ${victory.outcome.winner}`} role="status">
            {outcomeText(victory.outcome, victory.rules)}
          </p>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setReportView("run");
              setStage("report");
            }}
          >
            See the after-action report
          </button>
        </>
      )}
      <ul className="objectives">
        {objectives.map((o) => (
          <li key={o.id}>
            <span>{o.name}</span>
            <span className={`holder ${o.contested ? "contested" : o.holder}`}>{holderText(o)}</span>
          </li>
        ))}
      </ul>
      {victory && !victory.outcome && <p className="hint">{victoryProgress(victory, objectives, time)}</p>}
      {victory?.outcome && <p className="hint">You can play on to see what happens next; the outcome stands.</p>}
    </section>
  );
}

/** How far each side's plan has got: a side sees only its own. */
function Phases() {
  const view = useRunStore((s) => s.view);
  const all = useRunStore((s) => s.snapshot?.phases);
  const time = useRunStore((s) => s.snapshot?.time ?? 0);
  const shown = all?.filter((p) => view === "all" || p.side === view) ?? [];
  if (shown.length === 0) return null;
  return (
    <section aria-label="Phases">
      <h2>Phases</h2>
      <ul className="arrivals">
        {shown.map((p) => (
          <li key={p.id}>
            <span>
              {p.name}
              {view === "all" && <span className="status"> ({p.side})</span>}
            </span>
            <span className="time">{phaseStatus(p, time)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** "ended H+2:10", "since H+1:00", "at H+3:00", "waiting". */
function phaseStatus(p: PhaseView, time: number): string {
  if (p.endedAt !== null) return `over at ${formatHOffset(p.endedAt)}`;
  if (p.startedAt !== null) return `since ${formatHOffset(p.startedAt)}`;
  if (p.startsAt !== null && p.startsAt >= time) return `at ${formatHOffset(p.startsAt)}`;
  return "waiting";
}

/** The units still to arrive, and when: a side sees only its own. */
function Reinforcements() {
  const view = useRunStore((s) => s.view);
  const all = useRunStore((s) => s.snapshot?.reinforcements);
  const coming = all?.filter((r) => view === "all" || r.side === view) ?? [];
  if (coming.length === 0) return null;
  return (
    <section aria-label="Arriving later">
      <h2>Arriving later</h2>
      <ul className="arrivals">
        {coming.map((r) => (
          <li key={r.id}>
            <span>
              {r.name}
              {r.aboard > 0 && <span className="status"> with {r.aboard} aboard</span>}
              {r.flight && <span className="status"> at its airbase</span>}
            </span>
            <span className="time">{formatSimTime(r.arrivesAt)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Orders of the selected unit, or how to select one. */
function SelectedUnit() {
  const unit = useRunStore((s) => (s.snapshot && s.selectedUnitId ? unitIndex(s.snapshot).get(s.selectedUnitId) : undefined));
  const known = useRunStore((s) => s.knownUnits);
  const view = useRunStore((s) => s.view);
  const ai = useRunStore((s) => s.snapshot?.ai);
  const sides = useRunStore((s) => s.sides);
  const rules = useRunStore((s) => s.rules.sim);
  if (!unit) {
    return (
      <section aria-label="Orders">
        <h2>Orders</h2>
        <p className="hint">
          Click a unit on the globe to select it (flights waiting at their airbase: pick one under Air). Then right-click the map to send it there, or
          right-click an enemy unit your side has spotted to attack it; Shift + right-click adds the order after the current ones. Orders can be given
          while paused (at H-hour this is your plan) or while the run plays. Units fire on their own at any enemy their side sees in range, and refill
          their fuel and ammunition when they halt, out of the fight, near a friendly supply unit or depot.
        </p>
      </section>
    );
  }
  const hold = () => simClient.command({ kind: "setOrders", unit: unit.id, orders: [] });
  const f = unit.flight;
  const fixed = isFixed(unit);
  const ship = unit.mobility === "sea";
  const byComputer = Boolean(ai?.[unit.side]);
  const sideName = SIDE_ROLE[unit.side].toLowerCase();
  const fuel = formatFuel(unit);
  const cargo = formatCargo(unit);
  const missiles = formatMissiles(unit, rules.weapons);
  const layer = unit.stores.some((s) => rules.weapons[s.weapon]?.mine && s.rounds > 0);
  const minefieldKm = (2 * rules.naval.minefieldRadiusM) / 1000;
  const shoreKm = rules.naval.shoreRangeM / 1000;
  const troopsAboard = unit.lift && (
    <>
      <dt>Troops aboard</dt>
      <dd>
        {tonnes(unit.lift.usedT)} of {tonnes(unit.lift.capacityT)}; it {f ? "sets them down" : "lands them"}, or takes them aboard, at about{" "}
        {tonnes(unit.lift.ratePerHour)} an hour
        {unit.embarked.map((u) => (
          <div key={u.id} className="element">
            {u.name}: {Math.round(u.strength * 100)}%, {tonnes(u.weightT ?? 0)}
          </div>
        ))}
      </dd>
    </>
  );
  const resupply = resupplyText(unit, (id) => (known[id] ? nameInView(view, known[id]) : id));
  const supplyKm = rules.supply.rangeM / 1000;
  const targetName = (id: string | null) => {
    const t = id ? known[id] : undefined;
    return t ? nameInView(view, t) : "an enemy unit";
  };
  return (
    <section aria-label="Selected unit">
      <h2>{unit.name}</h2>
      <dl className="facts">
        <dt>Side</dt>
        <dd>{sideLabel(unit.side, sides[unit.side])}</dd>
        {unit.readyAt !== null && !f && (
          <>
            <dt>Ready</dt>
            <dd>Not until {formatSimTime(unit.readyAt)}: it holds where it is, and its orders wait until then</dd>
          </>
        )}
        {f ? (
          <>
            <dt>Flies</dt>
            <dd>
              At {f.cruiseKph.toLocaleString("en-US")} km/h, up to {formatDuration(f.enduranceSeconds)} in the air
            </dd>
            <dt>Status</dt>
            <dd>{flightStatusText(unit)}</dd>
            {!atBase(unit) && (
              <>
                <dt>Fuel</dt>
                <dd>{formatDuration(f.fuelSeconds)} of flying left</dd>
              </>
            )}
            <dt>Weapons</dt>
            <dd>{formatStores(unit)}</dd>
            {troopsAboard}
          </>
        ) : (
          <>
            <dt>Moves</dt>
            <dd>{fixed ? "Never: a fixed installation" : formatMobility(unit.mobility, unit.maxSpeedKph)}</dd>
            {ship && unit.heightM !== null && (
              <>
                <dt>Horizon</dt>
                <dd>About {Math.round(horizonM(unit.heightM, unit.heightM) / 1000)} km against a ship of its height: its radar reaches further, but not past the curve of the sea</dd>
              </>
            )}
            {unit.sweepPerHour > 0 && (
              <>
                <dt>Mine clearance</dt>
                <dd>
                  About {unit.sweepPerHour.toLocaleString("en-US")} mines an hour in an enemy minefield it is in; it never sets one off itself
                </dd>
              </>
            )}
            {troopsAboard}
            {unit.weightT !== null && (
              <>
                <dt>Weight</dt>
                <dd>{tonnes(unit.weightT)}: what a landing ship has to lift</dd>
              </>
            )}
            {fuel && (
              <>
                <dt>Fuel</dt>
                <dd>{fuel}</dd>
              </>
            )}
            {unit.stores.length > 0 && (
              <>
                <dt>Ammunition</dt>
                <dd>
                  {unit.stores.map((s) => (
                    <div key={s.weapon} className="element">
                      {s.name}: {s.rounds.toLocaleString("en-US")} of {s.full.toLocaleString("en-US")}
                    </div>
                  ))}
                </dd>
              </>
            )}
            {missiles.length > 0 && (
              <>
                <dt>Missiles</dt>
                <dd>
                  {missiles.map((line) => (
                    <div key={line} className="element">
                      {line}
                    </div>
                  ))}
                  <div className="element">At any enemy ship its side sees in reach, even one it cannot see itself.</div>
                </dd>
              </>
            )}
            {cargo && (
              <>
                <dt>Supplies</dt>
                <dd>{cargo}</dd>
              </>
            )}
            {resupply && (
              <>
                <dt>Supply</dt>
                <dd>{resupply}</dd>
              </>
            )}
          </>
        )}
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
      {unit.broken && (
        <p className="warning">
          {f
            ? "No longer combat effective: it flies back to base and stays there."
            : "No longer combat effective: it has halted and will not attack or fire. Order it to move to pull it back out of range."}
        </p>
      )}
      {unit.fuel === 0 && (
        <p className="warning">Out of fuel: it cannot move until a friendly supply unit or depot within {supplyKm} km refuels it.</p>
      )}
      {!unit.broken && unit.suppression >= 0.25 && (
        <p className="warning">Suppressed ({Math.round(unit.suppression * 100)}%): incoming fire is slowing its own fire.</p>
      )}
      {unit.orders.length === 0 ? (
        <p>
          {fixed ? "A fixed installation: it takes no orders." : !f ? "Holding position." : atBase(unit) ? "Waiting at its airbase for orders." : "No orders: flying back to base."}
        </p>
      ) : (
        <ol className="order-list">
          {unit.orders.map((o, k) => (
            <li key={o.id}>
              {o.kind === "attack" ? (
                <>
                  Attack {targetName(o.target)}
                  {k === 0 && <span className="order-state"> {(f && groundedState(f)) ?? (o.engaged ? "engaging" : "closing in")}</span>}
                </>
              ) : o.kind === "layMines" ? (
                <>
                  Lay mines at <span className="mono">{formatLatLon(o.to)}</span>
                  {k === 0 && o.next > 0 && <span className="order-state"> {o.laying ? "laying" : "under way"}</span>}
                </>
              ) : o.kind === "land" ? (
                <>
                  Land troops at <span className="mono">{formatLatLon(o.to)}</span>
                  {k === 0 && o.next > 0 && (
                    <span className="order-state"> {(f && groundedState(f)) ?? (o.landing ? (f ? "setting down" : "landing") : f ? "flying out" : "under way")}</span>
                  )}
                </>
              ) : o.kind === "pickup" ? (
                <>
                  Pick up {o.troops && known[o.troops] ? known[o.troops]!.name : "troops"}
                  {k === 0 && <span className="order-state"> {(f && groundedState(f)) ?? (o.boarding ? "taking them aboard" : "flying to them")}</span>}
                </>
              ) : o.kind === "embark" ? (
                <>
                  Embark on {o.ship && known[o.ship] ? known[o.ship]!.name : "a landing ship"}
                  {k === 0 && o.next > 0 && <span className="order-state"> {o.boarding ? "going aboard" : "under way"}</span>}
                </>
              ) : o.kind === "patrol" ? (
                <>
                  Patrol over <span className="mono">{formatLatLon(o.to)}</span>
                  {k === 0 && <span className="order-state"> {(f && groundedState(f)) ?? (o.onStation ? "on station" : "flying out")}</span>}
                </>
              ) : (
                <>
                  Move to <span className="mono">{formatLatLon(o.to)}</span>
                  {k === 0 && o.next > 0 && <span className="order-state"> under way</span>}
                </>
              )}
              {/* A landing ship stops at the water's edge, and a unit going aboard on the shore, as they should. */}
              {o.blocked && o.kind !== "land" && o.kind !== "embark" && (
                <div className="warning">Cannot be reached: the unit goes to the closest point it can reach.</div>
              )}
            </li>
          ))}
        </ol>
      )}
      <div className="row">
        {!fixed && !byComputer && (
          <button
            type="button"
            className="btn"
            disabled={unit.orders.length === 0}
            onClick={hold}
            title={f ? "Clear all orders: in the air it flies back to base" : "Stop and clear all orders"}
          >
            {f ? "Recall" : "Hold"}
          </button>
        )}
        <button type="button" className="btn" onClick={() => useRunStore.getState().selectUnit(null)} title="Deselect (Esc)">
          Done
        </button>
      </div>
      {byComputer ? (
        <p className="hint">
          Played by the computer: these are its orders. Take over the {sideName} under Sides to give it orders yourself. Esc: deselect.
        </p>
      ) : f && unit.lift ? (
        <p className="hint">
          Right-click a friendly land unit: fly to it and take it aboard (none heavier than {tonnes(unit.lift.craftT)} a vehicle). With troops aboard, or
          Shift + right-click after a pickup, right-click a point on land in the theater: fly there, low, and set them down on it, one unit after another;
          then it flies home. Otherwise right-click the map: patrol over that point. Shift + right-click: add after the current orders. Esc: deselect.
          Flying low, hills hide it from radar, but troops and air defences that see it fire at it.
        </p>
      ) : f ? (
        <p className="hint">
          Right-click the map: patrol over that point. It holds there, firing at any enemy its side sees within reach of its weapons, until it runs low
          on fuel or out of weapons; then it lands, is refuelled and rearmed ({Math.round(rules.air.turnaroundSeconds / 60)} min) and flies back.
          Right-click an enemy unit your side has spotted: attack it. Shift + right-click: add after the current orders. Esc: deselect.
          {unit.targetClass === "rotary-wing" && " Helicopters fly low: hills hide them from radar, and from what they would see."}
        </p>
      ) : fixed ? (
        <p className="hint">
          Friendly units within {supplyKm} km (the wide shaded ring) that are at a halt and not fighting draw fuel and ammunition from its stock (ships
          rearm here too), and supply units reload their cargo here. Esc: deselect.
        </p>
      ) : ship ? (
        <p className="hint">
          Right-click open water: sail there, on a route that keeps to the water (a point on land: the closest water it can reach). Right-click an enemy unit
          your side has spotted: attack it. Shift + right-click: add after the current orders. Esc: deselect. The dashed ring is the reach of its best sensor
          against a large target; at sea the horizon cuts that short. It fires on its own at any enemy its side sees in range: its guns at what it can see
          itself, its anti-ship missiles at any ship its side has spotted, beyond its own horizon too, one salvo at a time. Its SAMs and close-in guns shoot
          at incoming missiles once its radar picks them up. It rearms at a halt, out of the fight, within {supplyKm} km of a friendly naval base or depot.
          {layer && ` Alt + right-click open water: sail there and lay its mines, a field ${minefieldKm} km across that enemy ships under way may set off.`}
          {unit.sweepPerHour > 0
            ? " Send it into an enemy minefield to clear it: it finds one with its sonar as it comes near."
            : " Its routes keep clear of enemy minefields your side has found."}
          {unit.lift &&
            ` With troops aboard, right-click a point ashore to land them: it sails to the water nearest the point and puts them ashore within ${shoreKm} km, one unit after another, and each moves on to the point. To take troops aboard, select a land unit and right-click this ship; it boards once the ship is at a halt within ${shoreKm} km of it.`}
        </p>
      ) : (
        <p className="hint">
          Right-click: new destination, or attack an enemy unit. Shift + right-click: add after the current orders. Esc: deselect. The dashed ring is the
          furthest it can spot a large target in the open; cover, smaller targets and hills bring that in.
          {missiles.length > 0 &&
            " It fires its missiles on its own, only while halted, at any enemy ship its side sees in reach; the computer, playing it, keeps it where it is."}
          {unit.cargo &&
            ` Friendly units within ${supplyKm} km (the wide shaded ring) that are at a halt and not fighting draw fuel and ammunition from its cargo; send it to a depot to reload.`}
          {unit.weightT !== null &&
            " Right-click a friendly landing ship: go aboard it, once it is at a halt by the shore. To fly it, select transport helicopters and right-click it."}
        </p>
      )}
    </section>
  );
}

/** "1,200 t". */
function tonnes(t: number): string {
  return `${Math.round(t).toLocaleString("en-US")} t`;
}

/** What a flight not yet flying its first order is doing about it; null once it is. */
function groundedState(f: FlightState): string | null {
  if (f.status === "airborne") return null;
  return f.status === "ready" ? "taking off" : "once refuelled and rearmed";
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

function weaponName(id: string): string {
  return WEAPONS[id]?.name ?? id;
}

function EventLog() {
  const allEvents = useRunStore((s) => s.log);
  const known = useRunStore((s) => s.knownUnits);
  const view = useRunStore((s) => s.view);
  const objectives = useRunStore((s) => s.snapshot?.objectives);
  const log = view === "all" ? allEvents : allEvents.filter((e) => eventInView(e, view, (id) => known[String(id)]?.side));
  if (allEvents.length === 0) return null;
  // Units, and the objectives the computer's orders can be about.
  const nameOf = (id: unknown) => {
    const u = known[String(id)];
    return u ? nameInView(view, u) : (objectives?.find((o) => o.id === id)?.name ?? String(id));
  };
  // A side's log does not name the enemy unit that fired on it: it may never have been seen.
  const shooterKnown = (id: unknown) => view === "all" || known[String(id)]?.side === view;
  const isFlight = (id: unknown) => known[String(id)]?.flight === true;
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
              <span className="mono">{formatSimTime(e.time)}</span> {describeEvent(e, nameOf, { platformName, weaponName, shooterKnown, isFlight })}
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

import { SIDES, type SideId } from "@whatifsim/sim";
import { useEffect, useState } from "react";
import { AssumptionsView } from "../assumptions/AssumptionsView";
import { genericDataOnly } from "../assumptions/list";
import { OddsView } from "../odds/OddsView";
import { describeEvent } from "../run/describeEvent";
import { formatHOffset, formatSimTime } from "../run/format";
import { outcomeText } from "../run/objectives";
import { sideLabel } from "../scenario/countries";
import { useAppStore } from "../state/appStore";
import { useRunStore } from "../state/runStore";
import { SIDE_COLOR, useReportFeed } from "./chartKit";
import { ControlChart } from "./ControlChart";
import { LossChart } from "./LossChart";
import { ChangedNumbers, Disclaimer } from "./ReportNotes";
import { openTablesWhilePrinting } from "./exportReport";
import { total, type RunRecord } from "./record";
import { DOMAIN_LABEL, EVENT_GROUPS, eventGroup, eventSide, heldAtEnd, lossRows, percent, type EventGroup } from "./view";

/** Ids of the report's sections, for the panel's links. */
export const REPORT_SECTIONS = [
  { id: "report-outcome", label: "Outcome" },
  { id: "report-control", label: "Area control over time" },
  { id: "report-losses-time", label: "Losses over time" },
  { id: "report-losses-type", label: "Losses by type" },
  { id: "report-timeline", label: "Timeline" },
] as const;

/** The Report stage's main view, in the space the globe takes in the other stages: the latest run's report, the odds, or the assumptions. */
export function ReportView() {
  const view = useAppStore((s) => s.reportView);
  useEffect(openTablesWhilePrinting, []);
  return view === "odds" ? <OddsView /> : view === "assumptions" ? <AssumptionsView /> : <RunReport />;
}

/** The after-action report of the latest run. */
function RunReport() {
  useReportFeed();
  const record = useRunStore((s) => s.report);
  const sides = useRunStore((s) => s.sides);
  const hasRun = useRunStore((s) => s.snapshot !== null);
  const setStage = useAppStore((s) => s.setStage);

  if (!hasRun || !record) {
    return (
      <div className="report-view">
        <div className="report-empty">
          <h2>No run yet</h2>
          <p>{hasRun ? "Reading the run…" : "Start a run in the Run tab: its report builds up here as it plays, and stays until the next run starts."}</p>
          {!hasRun && (
            <button type="button" className="btn primary" onClick={() => setStage("run")}>
              Go to the Run tab
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="report-view">
      <article className="report-doc" aria-label="After-action report">
        <ReportHeader record={record} />
        <section id="report-outcome" aria-label="Outcome" className="report-section">
          <Tiles record={record} />
        </section>
        {record.objectives.length > 0 && (
          <section id="report-control" aria-label="Area control over time" className="report-section">
            <h2>Who held each objective</h2>
            <ControlChart record={record} />
          </section>
        )}
        <section id="report-losses-time" aria-label="Losses over time" className="report-section">
          <h2>Platforms lost over time</h2>
          <LossChart record={record} />
        </section>
        <section id="report-losses-type" aria-label="Losses by type" className="report-section">
          <h2>Losses by type</h2>
          <LossesByType record={record} />
        </section>
        <section id="report-timeline" aria-label="Timeline" className="report-section">
          <h2>Timeline</h2>
          <Timeline record={record} />
        </section>
        <Disclaimer generic={genericDataOnly(Object.keys(record.platforms), SIDES.map((side) => sides[side].country))} />
      </article>
    </div>
  );
}

function ReportHeader({ record }: { record: RunRecord }) {
  const title = useRunStore((s) => s.title);
  const sides = useRunStore((s) => s.sides);
  const running = useRunStore((s) => s.snapshot?.running ?? false);
  const assumptions = useRunStore((s) => s.assumptions);
  const state = record.outcome
    ? `Decided at ${formatHOffset(record.outcome.time)}${formatHOffset(record.time) !== formatHOffset(record.outcome.time) ? `, played on to ${formatHOffset(record.time)}` : ""}`
    : `${running ? "Still running" : "Paused"} at ${formatHOffset(record.time)}: the report so far`;
  return (
    <header className="report-header">
      <h1>After-action report{title ? `: ${title}` : ""}</h1>
      <p>
        {sideLabel("attacker", sides.attacker)} against {sideLabel("defender", sides.defender)}. {state}.
      </p>
      <ChangedNumbers assumptions={assumptions} />
      <p className="hint">
        The fog of war is lifted here: both sides are shown in full. One run is one possible course of events, not a forecast: results are model outputs
        under stated assumptions.
      </p>
    </header>
  );
}

/** The headline numbers: how the run ended, what each side lost, and the ground the attacker held. */
function Tiles({ record }: { record: RunRecord }) {
  const outcome = record.outcome;
  const decided = outcome
    ? { value: outcome.winner === "attacker" ? "Attacker wins" : "Defender wins", detail: outcomeText(outcome, record.victory!).replace(/^The (attacker|defender) wins /, "") }
    : record.victory
      ? { value: "Undecided", detail: `so far, at ${formatHOffset(record.time)}; the defender wins at ${formatHOffset(record.victory.timeLimit)} unless the attacker wins first` }
      : { value: "Not decided", detail: "The scenario has no objectives, so no side wins." };
  return (
    <div className="report-tiles">
      <div className="tile">
        <div className="tile-label">Outcome</div>
        <div className="tile-value">{decided.value}</div>
        <div className="tile-detail">{decided.detail}</div>
      </div>
      {SIDES.map((side) => {
        const lost = total(record.lost[side]);
        const brought = total(record.brought[side]);
        return (
          <div className="tile" key={side}>
            <div className="tile-label">
              <span className="legend-box" style={{ background: SIDE_COLOR[side] }} aria-hidden="true" /> {side === "attacker" ? "Attacker" : "Defender"} losses
            </div>
            <div className="tile-value">
              {lost.toLocaleString("en-US")} {lost === 1 ? "platform" : "platforms"}
            </div>
            <div className="tile-detail">
              of {brought.toLocaleString("en-US")} in the theater ({percent(brought > 0 ? lost / brought : 0)})
            </div>
          </div>
        );
      })}
      {record.objectives.length > 0 && (
        <div className="tile">
          <div className="tile-label">Objectives the attacker holds</div>
          <div className="tile-value">
            {heldAtEnd(record)} of {record.objectives.length}
          </div>
          <div className="tile-detail">
            at {formatHOffset(record.time)}
            {record.victory ? `; it needs ${record.victory.needed}` : ""}
          </div>
        </div>
      )}
    </div>
  );
}

/** Each side's platforms by type: how many it had in the theater, and how many it lost, as a meter list. */
function LossesByType({ record }: { record: RunRecord }) {
  const sides = useRunStore((s) => s.sides);
  return (
    <div className="loss-columns">
      {SIDES.map((side) => {
        const rows = lossRows(record, side);
        const domains = new Set(rows.map((r) => r.domain));
        return (
          <div key={side} className="loss-column">
            <h3>
              <span className="legend-box" style={{ background: SIDE_COLOR[side] }} aria-hidden="true" /> {sideLabel(side, sides[side])}
            </h3>
            {rows.length === 0 ? (
              <p className="hint">No forces.</p>
            ) : (
              <table className="meter-list">
                <thead className="visually-hidden">
                  <tr>
                    <th>Platform</th>
                    <th>Share lost</th>
                    <th>Lost of those in the theater</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <LossRowView key={r.platform} row={r} side={side} groupLabel={domains.size > 1 && rows[i - 1]?.domain !== r.domain ? DOMAIN_LABEL[r.domain] : null} />
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
    </div>
  );
}

function LossRowView({ row, side, groupLabel }: { row: ReturnType<typeof lossRows>[number]; side: SideId; groupLabel: string | null }) {
  const share = row.brought > 0 ? Math.min(1, row.lost / row.brought) : row.lost > 0 ? 1 : 0;
  return (
    <>
      {groupLabel && (
        <tr className="group-row">
          <th colSpan={3} scope="colgroup">
            {groupLabel}
          </th>
        </tr>
      )}
      <tr>
        <th scope="row" className="meter-name">
          {row.name}
        </th>
        <td className="meter-cell">
          <span className="meter" style={{ background: `${SIDE_COLOR[side]}33` }}>
            {share > 0 && <span className="meter-fill" style={{ width: `${share * 100}%`, background: SIDE_COLOR[side] }} />}
          </span>
        </td>
        <td className="num meter-figure">
          {row.lost} of {row.brought}
        </td>
      </tr>
    </>
  );
}

/** The run's key events, oldest first, with a filter by kind. */
function Timeline({ record }: { record: RunRecord }) {
  const [hidden, setHidden] = useState<ReadonlySet<EventGroup>>(new Set());
  const nameOf = (id: unknown) => record.units[String(id)]?.name ?? record.objectives.find((o) => o.id === id)?.name ?? String(id);
  const isFlight = (id: unknown) => record.units[String(id)]?.flight === true;
  const counts = new Map<EventGroup, number>();
  for (const e of record.events) counts.set(eventGroup(e), (counts.get(eventGroup(e)) ?? 0) + 1);
  const shown = record.events.filter((e) => !hidden.has(eventGroup(e)));
  const toggle = (g: EventGroup) =>
    setHidden((h) => {
      const next = new Set(h);
      if (next.has(g)) next.delete(g);
      else next.add(g);
      return next;
    });
  return (
    <>
      <div className="row timeline-filters screen-only" role="group" aria-label="Show in the timeline">
        {EVENT_GROUPS.map((g) => (
          <button key={g.id} type="button" className="choice" aria-pressed={!hidden.has(g.id)} onClick={() => toggle(g.id)}>
            {g.label} ({counts.get(g.id) ?? 0})
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <p className="hint">Nothing to show{record.events.length > 0 ? " with these filters" : " yet"}.</p>
      ) : (
        <ol className="report-timeline">
          {shown.map((e, i) => {
            const side = eventSide(e, record.units);
            return (
              <li key={`${e.tick}-${i}`}>
                <span className="mono">{formatSimTime(e.time)}</span>
                <span className="side-dot" style={{ background: side ? SIDE_COLOR[side] : "transparent" }} title={side ?? "both sides"} aria-hidden="true" />
                <span>{describeEvent(e, nameOf, { isFlight })}</span>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}

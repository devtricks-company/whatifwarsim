import { SIDES, type SideId } from "@whatifsim/sim";
import { useMemo } from "react";
import { formatHOffset } from "../run/format";
import { SIDE_COLOR, useWidth } from "../report/chartKit";
import { DOMAIN_LABEL, percent } from "../report/view";
import { scenarioDataGeneric } from "../assumptions/list";
import { ChangedNumbers, Disclaimer } from "../report/ReportNotes";
import { sideLabel } from "../scenario/countries";
import { useOddsStale, useOddsStore, type OddsBasis } from "../state/oddsStore";
import type { RunSummary } from "./batch";
import { LossRangeChart, whole } from "./LossRangeChart";
import { OddsCompare } from "./OddsCompare";
import { PLAYER_SIDES } from "./OddsPanel";
import { summarize, type OddsSummary, type TypeSpread } from "./stats";
import { WinTimeChart } from "./WinTimeChart";

/** The odds across many runs of the scenario, in the space the globe takes in the other stages. */
export function OddsView() {
  const runs = useOddsStore((s) => s.runs);
  const status = useOddsStore((s) => s.status);
  const basis = useOddsStore((s) => s.basis);
  const error = useOddsStore((s) => s.error);
  const kept = useOddsStore((s) => s.kept);
  const summary = useMemo(() => summarize([...runs].sort((a, b) => a.index - b.index)), [runs]);

  if (!basis || !summary) {
    return (
      <div className="report-view">
        <div className="report-empty">
          <h2>{status === "running" ? "Running…" : "No odds yet"}</h2>
          <p>
            {status === "running"
              ? "The first runs are being played."
              : "Choose how many runs in the panel on the left, then run them: each run plays the scenario to its outcome with its own random draws."}
          </p>
          {error && (
            <p className="error" role="alert">
              {error}
            </p>
          )}
        </div>
      </div>
    );
  }
  return (
    <div className="report-view">
      <article className="report-doc" aria-label="Odds across runs">
        <OddsHeader basis={basis} summary={summary} />
        {kept && kept.basis !== basis && <OddsCompare kept={kept} basis={basis} runs={runs} summary={summary} />}
        <section id="odds-outcome" aria-label="Who won" className="report-section">
          <Tiles basis={basis} summary={summary} />
          <WinShareBar summary={summary} />
        </section>
        <section id="odds-when" aria-label="When the attacker won" className="report-section">
          <h2>When the attacker won</h2>
          {summary.winTimes.length > 0 ? (
            <WinTimeChart times={summary.winTimes} runs={summary.runs} />
          ) : (
            <p className="hint">The attacker won none of these runs: the defender held out until {formatHOffset(basis.victory.timeLimit)} in every one.</p>
          )}
        </section>
        <section id="odds-losses" aria-label="Losses across runs" className="report-section">
          <h2>Platforms lost per run</h2>
          <LossRangeChart lost={summary.lost} brought={summary.brought} />
        </section>
        <section id="odds-types" aria-label="Losses by type" className="report-section">
          <h2>Losses by type</h2>
          <p className="hint section-intro">Platforms lost per run: the median, then in brackets the range of the middle 8 runs in 10.</p>
          <LossesByType basis={basis} summary={summary} />
        </section>
        <section id="odds-runs" aria-label="Every run" className="report-section">
          <h2>Every run</h2>
          <RunTable runs={runs} />
        </section>
        <Disclaimer generic={scenarioDataGeneric(basis.scenario)} />
      </article>
    </div>
  );
}

function OddsHeader({ basis, summary }: { basis: OddsBasis; summary: OddsSummary }) {
  const status = useOddsStore((s) => s.status);
  const total = useOddsStore((s) => s.total);
  const startedAt = useOddsStore((s) => s.startedAt);
  const finishedAt = useOddsStore((s) => s.finishedAt);
  const stale = useOddsStale();
  const seconds = startedAt && finishedAt ? Math.max(1, Math.round((finishedAt - startedAt) / 1000)) : null;
  const state =
    status === "running"
      ? `So far: ${summary.runs} of ${total} runs`
      : status === "stopped"
        ? `Stopped after ${summary.runs} of ${total} runs`
        : status === "error"
          ? `${summary.runs} of ${total} runs, then a run failed`
          : `${summary.runs} runs${seconds ? `, in ${seconds} s` : ""}`;
  const played = basis.played.map((side) => (side === "attacker" ? "attacker" : "defender")).join(" and ");
  return (
    <header className="report-header">
      <h1>Odds{basis.title ? `: ${basis.title}` : ""}</h1>
      <p>
        {sideLabel("attacker", basis.sides.attacker)} against {sideLabel("defender", basis.sides.defender)}. {state}.
        {basis.played.length > 0 && ` The ${played}, played by "${PLAYER_SIDES.find((p) => p.id === basis.players)!.label}".`}
      </p>
      <ChangedNumbers assumptions={basis.scenario.assumptions} />
      {stale && <p className="warning">The scenario has changed since these runs: they are the odds of the scenario as it was.</p>}
      <p className="hint">
        How often each side won in this model, under its assumptions: not a forecast. The 95% range shows how sure the share is after this many runs; it
        says nothing about how good the model's numbers are.
      </p>
    </header>
  );
}

/** The headline figures: each side's share of wins, and when the attacker won. */
function Tiles({ basis, summary }: { basis: OddsBasis; summary: OddsSummary }) {
  const { runs, wins, attackerRange: range, winTime } = summary;
  return (
    <div className="report-tiles">
      <div className="tile">
        <div className="tile-label">
          <span className="legend-box" style={{ background: SIDE_COLOR.attacker }} aria-hidden="true" /> Attacker wins
        </div>
        <div className="tile-value">{percent(summary.attackerShare)}</div>
        <div className="tile-detail">
          {wins.attacker} of {runs} runs; 95% range {percent(range.low)} to {percent(range.high)}
        </div>
      </div>
      <div className="tile">
        <div className="tile-label">
          <span className="legend-box" style={{ background: SIDE_COLOR.defender }} aria-hidden="true" /> Defender wins
        </div>
        <div className="tile-value">{percent(wins.defender / runs)}</div>
        <div className="tile-detail">
          {wins.defender} of {runs} runs, holding out until {formatHOffset(basis.victory.timeLimit)}
        </div>
      </div>
      <div className="tile">
        <div className="tile-label">When the attacker won</div>
        <div className="tile-value">{winTime ? formatHOffset(winTime.median) : "Never"}</div>
        <div className="tile-detail">
          {winTime
            ? winTime.min === winTime.max
              ? "in every run it won"
              : `median; 8 of its wins in 10 between ${formatHOffset(winTime.p10)} and ${formatHOffset(winTime.p90)}`
            : "in these runs"}
        </div>
      </div>
      <div className="tile">
        <div className="tile-label">Platforms lost per run</div>
        <div className="tile-value">
          {whole(summary.lost.attacker.median)} <span className="tile-vs">to</span> {whole(summary.lost.defender.median)}
        </div>
        <div className="tile-detail">
          median, attacker to defender, of {summary.brought.attacker} and {summary.brought.defender}
        </div>
      </div>
    </div>
  );
}

/** Each side's share of the runs as one bar, with the 95% range of the attacker's share above it. */
function WinShareBar({ summary }: { summary: OddsSummary }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const { attackerShare: share, attackerRange: range } = summary;
  const BAR_Y = 18;
  const BAR_H = 16;
  const split = share * width;
  // 2px of surface between the two parts, when there are two.
  const parts = [
    { side: "attacker" as SideId, x0: 0, x1: share >= 1 ? width : split - 1 },
    { side: "defender" as SideId, x0: share <= 0 ? 0 : split + 1, x1: width },
  ].filter((p) => p.x1 - p.x0 > 0 && (p.side === "attacker" ? share > 0 : share < 1));
  return (
    <div className="win-share">
      <div className="chart-box" ref={box}>
        {width > 0 && (
          <svg
            width={width}
            height={BAR_Y + BAR_H + 2}
            viewBox={`0 0 ${width} ${BAR_Y + BAR_H + 2}`}
            role="img"
            aria-label={`The attacker won ${percent(share)} of the runs (95% range ${percent(range.low)} to ${percent(range.high)}), the defender ${percent(1 - share)}.`}
          >
            {parts.map((p) => (
              <rect key={p.side} x={p.x0} y={BAR_Y} width={p.x1 - p.x0} height={BAR_H} rx={3} fill={SIDE_COLOR[p.side]} />
            ))}
            <g className="range-bracket">
              <line x1={range.low * width} x2={range.high * width} y1={8} y2={8} />
              <line x1={range.low * width} x2={range.low * width} y1={3} y2={13} />
              <line x1={range.high * width} x2={range.high * width} y1={3} y2={13} />
            </g>
          </svg>
        )}
      </div>
      <div className="win-share-labels">
        <span>Attacker {percent(share)}</span>
        <span className="hint">Bracket: the 95% range of the attacker's share</span>
        <span>Defender {percent(1 - share)}</span>
      </div>
    </div>
  );
}

/** Each side's platforms by type: the median lost per run, as a meter, and the middle 80% of runs. */
function LossesByType({ basis, summary }: { basis: OddsBasis; summary: OddsSummary }) {
  return (
    <div className="loss-columns">
      {SIDES.map((side) => {
        const rows = summary.byType[side];
        const domains = new Set(rows.map((r) => r.domain));
        return (
          <div key={side} className="loss-column">
            <h3>
              <span className="legend-box" style={{ background: SIDE_COLOR[side] }} aria-hidden="true" /> {sideLabel(side, basis.sides[side])}
            </h3>
            {rows.length === 0 ? (
              <p className="hint">No forces.</p>
            ) : (
              <table className="meter-list">
                <thead>
                  <tr className="meter-head">
                    <th>Platform</th>
                    <th>
                      <span className="visually-hidden">Median share lost</span>
                    </th>
                    <th className="num">Lost</th>
                    <th className="num">Of</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <TypeRow key={r.platform} row={r} side={side} groupLabel={domains.size > 1 && rows[i - 1]?.domain !== r.domain ? DOMAIN_LABEL[r.domain] : null} />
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

function TypeRow({ row, side, groupLabel }: { row: TypeSpread; side: SideId; groupLabel: string | null }) {
  const share = row.brought > 0 ? Math.min(1, row.lost.median / row.brought) : 0;
  return (
    <>
      {groupLabel && (
        <tr className="group-row">
          <th colSpan={4} scope="colgroup">
            {groupLabel}
          </th>
        </tr>
      )}
      <tr>
        <th scope="row" className="meter-name">
          {row.name}
        </th>
        <td className="meter-cell">
          <span className="meter" style={{ background: `${SIDE_COLOR[side]}33` }} title={`Median ${whole(row.lost.median)} of ${row.brought}`}>
            {share > 0 && <span className="meter-fill" style={{ width: `${share * 100}%`, background: SIDE_COLOR[side] }} />}
          </span>
        </td>
        <td className="num meter-figure">
          {whole(row.lost.median)}
          {Math.round(row.lost.p10) !== Math.round(row.lost.p90) && (
            <span className="range-text">
              {" "}
              ({whole(row.lost.p10)}–{whole(row.lost.p90)})
            </span>
          )}
        </td>
        <td className="num meter-figure">{row.brought}</td>
      </tr>
    </>
  );
}

/** Every run, in order: its seed, who won when, and what each side lost. */
function RunTable({ runs }: { runs: readonly RunSummary[] }) {
  const sorted = useMemo(() => [...runs].sort((a, b) => a.index - b.index), [runs]);
  const lost = (r: RunSummary, side: SideId) => Object.values(r.lost[side]).reduce((a, b) => a + b, 0);
  return (
    <details className="table-view">
      <summary>Show all {runs.length} runs</summary>
      <table>
        <thead>
          <tr>
            <th className="num">Run</th>
            <th className="num">Seed</th>
            <th>Winner</th>
            <th className="num">Decided at</th>
            <th className="num">Objectives held</th>
            <th className="num">Attacker lost</th>
            <th className="num">Defender lost</th>
          </tr>
        </thead>
        <tbody>
          {sorted.map((r) => (
            <tr key={r.index}>
              <td className="num">{r.index + 1}</td>
              <td className="num">{r.seed}</td>
              <td>{r.outcome.winner === "attacker" ? "Attacker" : "Defender"}</td>
              <td className="num">{formatHOffset(r.outcome.time)}</td>
              <td className="num">{r.held}</td>
              <td className="num">{lost(r, "attacker")}</td>
              <td className="num">{lost(r, "defender")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

import { useMemo, useState, type KeyboardEvent } from "react";
import { formatHOffset } from "../run/format";
import { PLOT_INSET, SIDE_COLOR, TipRow, Tooltip, useWidth } from "../report/chartKit";
import { percent } from "../report/view";
import type { KeptOdds, OddsBasis } from "../state/oddsStore";
import type { RunSummary } from "./batch";
import { compareShares, whatDiffers, type Difference, type Pairs } from "./compare";
import { whole } from "./LossRangeChart";
import { summarize, type OddsSummary } from "./stats";

/** "+3", "−8", "0": percentage points, signed. */
export function points(share: number): string {
  const p = Math.round(share * 100);
  return p > 0 ? `+${p}` : p < 0 ? `−${-p}` : "0";
}

/** The comparison in one sentence: how far apart the attacker's share of wins is, and whether chance alone could explain it. */
export function verdict(kept: OddsSummary, latest: OddsSummary, d: Difference): string {
  const range = `95% range ${points(d.low)} to ${points(d.high)} points`;
  if (d.low > 0 || d.high < 0) {
    const n = Math.abs(Math.round(d.diff * 100));
    return `The attacker won ${n} percentage ${n === 1 ? "point" : "points"} ${d.diff > 0 ? "more" : "less"} often in the latest runs (${percent(latest.attackerShare)}, against ${percent(kept.attackerShare)}; ${range}): more than chance alone explains with this many runs.`;
  }
  return `The attacker won ${percent(kept.attackerShare)} of the kept runs and ${percent(latest.attackerShare)} of the latest: a difference of ${points(d.diff)} percentage points (${range}), within what chance alone gives with this many runs.`;
}

/** How the paired runs ended, in words. */
export function pairedText(p: Pairs): string {
  const same = p.both + p.neither;
  return `Both batches played the same random draws in each run, so they are compared run by run: of the ${p.pairs} runs both played, the attacker won ${p.onlyLatest} only in the latest batch and ${p.onlyKept} only in the kept one; the other ${same} ended the same way in both.`;
}

/** The latest batch against the one kept for comparison. */
export function OddsCompare({ kept, basis, runs, summary }: { kept: KeptOdds; basis: OddsBasis; runs: readonly RunSummary[]; summary: OddsSummary }) {
  const keptSummary = useMemo(() => summarize(kept.runs)!, [kept.runs]);
  const d = useMemo(() => compareShares(kept.runs, runs), [kept.runs, runs]);
  const differs = useMemo(() => whatDiffers(kept.basis, basis), [kept.basis, basis]);
  const rows = [
    { id: "kept", label: "Kept", summary: keptSummary },
    { id: "latest", label: "Latest", summary },
  ];
  return (
    <section id="odds-compare" aria-label="Compared with the kept odds" className="report-section">
      <h2>Compared with the kept odds{kept.basis.title && kept.basis.title !== basis.title ? ` (${kept.basis.title})` : ""}</h2>
      <ShareCompareChart rows={rows} />
      <p className="compare-verdict">{verdict(keptSummary, summary, d)}</p>
      {d.pairs && <p className="hint">{pairedText(d.pairs)}</p>}
      <h3 className="compare-subhead">What differs</h3>
      {differs.length === 0 ? (
        <p className="hint">Nothing: the same scenario, played the same way.</p>
      ) : (
        <ul className="differs">
          {differs.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      <table className="compare-table">
        <thead>
          <tr>
            <th scope="col">
              <span className="visually-hidden">Figure</span>
            </th>
            <th scope="col" className="num">
              Kept
            </th>
            <th scope="col" className="num">
              Latest
            </th>
          </tr>
        </thead>
        <tbody>
          <CompareRow label="Runs" kept={String(keptSummary.runs)} latest={String(summary.runs)} />
          <CompareRow
            label="Attacker wins (95% range)"
            kept={`${percent(keptSummary.attackerShare)} (${percent(keptSummary.attackerRange.low)}–${percent(keptSummary.attackerRange.high)})`}
            latest={`${percent(summary.attackerShare)} (${percent(summary.attackerRange.low)}–${percent(summary.attackerRange.high)})`}
          />
          <CompareRow
            label="When the attacker won (median)"
            kept={keptSummary.winTime ? formatHOffset(keptSummary.winTime.median) : "Never"}
            latest={summary.winTime ? formatHOffset(summary.winTime.median) : "Never"}
          />
          <CompareRow label="Attacker platforms lost per run (median)" kept={whole(keptSummary.lost.attacker.median)} latest={whole(summary.lost.attacker.median)} />
          <CompareRow label="Defender platforms lost per run (median)" kept={whole(keptSummary.lost.defender.median)} latest={whole(summary.lost.defender.median)} />
        </tbody>
      </table>
    </section>
  );
}

function CompareRow({ label, kept, latest }: { label: string; kept: string; latest: string }) {
  return (
    <tr>
      <th scope="row">{label}</th>
      <td className="num">{kept}</td>
      <td className="num">{latest}</td>
    </tr>
  );
}

const ROW_H = 30;
const TOP = 6;
const AXIS_H = 24;

/** The attacker's share of wins in each batch, as a dot on a 0–100% scale with its 95% range as a line. */
function ShareCompareChart({ rows }: { rows: readonly { id: string; label: string; summary: OddsSummary }[] }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const left = PLOT_INSET.left;
  const right = PLOT_INSET.right + 40;
  const plotW = Math.max(0, width - left - right);
  const x = (share: number) => left + share * plotW;
  const height = TOP + rows.length * ROW_H + AXIS_H;
  const mid = (i: number) => TOP + i * ROW_H + ROW_H / 2;
  const hovered = at === null ? null : rows[at];
  const text = (s: OddsSummary) => `${percent(s.attackerShare)} (${percent(s.attackerRange.low)}–${percent(s.attackerRange.high)})`;

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const step = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1;
      setAt((i) => Math.min(rows.length - 1, Math.max(0, (i ?? (step > 0 ? -1 : rows.length)) + step)));
    } else if (e.key === "Escape") setAt(null);
  };

  return (
    <div className="chart-box" ref={box}>
      {width > 0 && (
        <svg
          width={width}
          height={height}
          viewBox={`0 0 ${width} ${height}`}
          tabIndex={0}
          role="img"
          aria-label={`The attacker's share of wins: ${rows.map((r) => `${r.label.toLowerCase()} runs ${text(r.summary)}`).join("; ")}. Use the arrow keys to read each.`}
          onKeyDown={onKey}
          onBlur={() => setAt(null)}
          onPointerLeave={() => setAt(null)}
        >
          {[0, 0.25, 0.5, 0.75, 1].map((v) => (
            <g key={v}>
              <line x1={x(v)} x2={x(v)} y1={TOP} y2={TOP + rows.length * ROW_H} className={v === 0 ? "axis-line" : "grid-line"} />
              <text x={x(v)} y={TOP + rows.length * ROW_H + 16} textAnchor={v === 0 ? "start" : v === 1 ? "end" : "middle"} className="axis-label">
                {percent(v)}
              </text>
            </g>
          ))}
          {rows.map((r, i) => {
            const s = r.summary;
            const y = mid(i);
            return (
              <g key={r.id} className={at === i ? "mark active" : "mark"}>
                <text x={left - 12} y={y} textAnchor="end" dominantBaseline="central" className="axis-label strong">
                  {r.label}
                </text>
                <line x1={x(s.attackerRange.low)} x2={x(s.attackerRange.high)} y1={y} y2={y} stroke={SIDE_COLOR.attacker} strokeWidth={2} strokeLinecap="round" />
                <circle cx={x(s.attackerShare)} cy={y} r={5} fill={SIDE_COLOR.attacker} style={{ stroke: "var(--panel)" }} strokeWidth={2} />
                <text x={width - right + 12} y={y} dominantBaseline="central" className="axis-label">
                  {text(s)}
                </text>
                <rect x={0} y={y - ROW_H / 2} width={width} height={ROW_H} fill="transparent" onPointerEnter={() => setAt(i)} />
              </g>
            );
          })}
        </svg>
      )}
      {hovered && (
        <Tooltip x={x(hovered.summary.attackerShare)} y={mid(at!) + ROW_H / 2} width={width}>
          <div className="tip-title">{hovered.label} runs</div>
          <TipRow
            color={SIDE_COLOR.attacker}
            value={percent(hovered.summary.attackerShare)}
            label={`attacker wins, ${hovered.summary.wins.attacker} of ${hovered.summary.runs}; 95% range ${percent(hovered.summary.attackerRange.low)} to ${percent(hovered.summary.attackerRange.high)}`}
          />
        </Tooltip>
      )}
    </div>
  );
}

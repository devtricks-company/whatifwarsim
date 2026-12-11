import { useState, type KeyboardEvent } from "react";
import { formatHOffset } from "../run/format";
import { SIDE_COLOR, TipRow, Tooltip, useWidth } from "../report/chartKit";
import { countTicks, percent } from "../report/view";
import { quantile, timeBins } from "./stats";

const LEFT = 36;
const RIGHT = 16;
const TOP = 22;
const PLOT_H = 150;
const AXIS_H = 26;
/** Gap between neighbouring bars, px: the surface shows through. */
const GAP = 2;

/** A bar with its top corners rounded (radius up to 4px), standing on the baseline. */
function barPath(x0: number, x1: number, top: number, base: number): string {
  const r = Math.min(4, (x1 - x0) / 2, base - top);
  return `M${x0},${base}V${top + r}Q${x0},${top} ${x0 + r},${top}H${x1 - r}Q${x1},${top} ${x1},${top + r}V${base}Z`;
}

/** When the attacker won, over the runs it won: how many runs it won in each stretch of time (a histogram). */
export function WinTimeChart({ times, runs }: { times: readonly number[]; runs: number }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [at, setAt] = useState<number | null>(null);
  const plotW = Math.max(0, width - LEFT - RIGHT);
  const bins = timeBins(times, Math.max(4, Math.min(24, Math.floor(plotW / 28))));
  const start = bins[0]!.from;
  const end = bins.at(-1)!.to;
  const x = (t: number) => LEFT + ((t - start) / (end - start)) * plotW;
  const yTicks = countTicks(Math.max(...bins.map((b) => b.count)));
  const yMax = yTicks.at(-1)!;
  const y = (v: number) => TOP + PLOT_H - (v / yMax) * PLOT_H;
  const height = TOP + PLOT_H + AXIS_H;
  // Label every k-th bin edge, so labels stand at least 64px apart.
  const every = Math.max(1, Math.ceil(64 / Math.max(1, plotW / bins.length)));
  const edges = [...bins.map((b) => b.from), end].filter((_, i) => i % every === 0);
  const median = quantile(times, 0.5);
  const medianX = x(median);
  const hovered = at === null ? null : bins[at];

  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const step = e.key === "ArrowRight" ? 1 : -1;
      setAt((i) => Math.min(bins.length - 1, Math.max(0, (i ?? (step > 0 ? -1 : bins.length)) + step)));
    } else if (e.key === "Escape") setAt(null);
  };

  return (
    <>
      <div className="chart-box" ref={box}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            tabIndex={0}
            role="img"
            aria-label={`When the attacker won, in the ${times.length} runs it won: median ${formatHOffset(median)}. Use the left and right arrow keys to read each bar.`}
            onKeyDown={onKey}
            onBlur={() => setAt(null)}
            onPointerLeave={() => setAt(null)}
          >
            {yTicks.map((v) => (
              <g key={v}>
                <line x1={LEFT} x2={LEFT + plotW} y1={y(v)} y2={y(v)} className={v === 0 ? "axis-line" : "grid-line"} />
                <text x={LEFT - 6} y={y(v)} textAnchor="end" dominantBaseline="central" className="axis-label">
                  {v}
                </text>
              </g>
            ))}
            {bins.map((b, i) =>
              b.count > 0 ? (
                <path
                  key={b.from}
                  d={barPath(x(b.from) + GAP / 2, x(b.to) - GAP / 2, y(b.count), y(0))}
                  fill={SIDE_COLOR.attacker}
                  className={at === i ? "mark active" : "mark"}
                />
              ) : null,
            )}
            {edges.map((t, k) => (
              <text key={t} x={x(t)} y={TOP + PLOT_H + 16} textAnchor={k === 0 ? "start" : "middle"} className="axis-label">
                {formatHOffset(t)}
              </text>
            ))}
            <line x1={medianX} x2={medianX} y1={TOP - 4} y2={TOP + PLOT_H} className="marker-line" />
            <text x={medianX} y={TOP - 8} textAnchor={medianX > width - 90 ? "end" : medianX < LEFT + 90 ? "start" : "middle"} className="axis-label strong">
              Median {formatHOffset(median)}
            </text>
            {/* Hit areas: each bar's whole column. */}
            {bins.map((b, i) => (
              <rect key={b.from} x={x(b.from)} y={TOP} width={Math.max(1, x(b.to) - x(b.from))} height={PLOT_H} fill="transparent" onPointerEnter={() => setAt(i)} />
            ))}
          </svg>
        )}
        {hovered && (
          <Tooltip x={(x(hovered.from) + x(hovered.to)) / 2} y={TOP + PLOT_H + AXIS_H} width={width}>
            <div className="tip-title">
              {formatHOffset(hovered.from)} to {formatHOffset(hovered.to)}
            </div>
            <TipRow color={SIDE_COLOR.attacker} value={hovered.count} label={`${hovered.count === 1 ? "run" : "runs"} won by the attacker (${percent(hovered.count / runs)} of all runs)`} />
          </Tooltip>
        )}
      </div>
      <details className="table-view">
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th>From</th>
              <th>To</th>
              <th className="num">Runs the attacker won</th>
            </tr>
          </thead>
          <tbody>
            {bins.map((b) => (
              <tr key={b.from}>
                <td className="num">{formatHOffset(b.from)}</td>
                <td className="num">{formatHOffset(b.to)}</td>
                <td className="num">{b.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

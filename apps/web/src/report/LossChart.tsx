import { SIDES, type SideId } from "@whatifsim/sim";
import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { formatHOffset, formatSimTime } from "../run/format";
import { LegendItem, PLOT_INSET, SIDE_COLOR, TipRow, Tooltip, useWidth } from "./chartKit";
import type { RunRecord } from "./record";
import { countTicks, lossesAt, timeTicks } from "./view";

const LEFT = PLOT_INSET.left;
const RIGHT = PLOT_INSET.right;
const TOP = 16;
const PLOT_H = 180;
const AXIS_H = 26;
/** End labels closer than this vertically would overlap: the legend carries the totals instead. */
const LABEL_CLEARANCE = 14;

const ROLE: Record<SideId, string> = { attacker: "Attacker", defender: "Defender" };

/** Platforms each side had lost over the run: one step line per side, counting up from H-hour. */
export function LossChart({ record }: { record: Pick<RunRecord, "lossSeries" | "time" | "outcome"> }) {
  const [box, width] = useWidth<HTMLDivElement>();
  /** Index of the loss point under the crosshair. */
  const [at, setAt] = useState<number | null>(null);
  const series = record.lossSeries;
  const end = Math.max(record.time, 1);
  const final = series.at(-1)!.lost;
  const yTicks = countTicks(Math.max(final.attacker, final.defender, 1));
  const yMax = yTicks.at(-1)!;
  const plotW = Math.max(0, width - LEFT - RIGHT);
  const x = (t: number) => LEFT + (Math.min(t, end) / end) * plotW;
  const y = (v: number) => TOP + PLOT_H - (v / yMax) * PLOT_H;
  const height = TOP + PLOT_H + AXIS_H;
  const ticks = timeTicks(end, Math.max(2, Math.floor(plotW / 72)));

  const path = (side: SideId) => {
    let d = `M${x(0)},${y(series[0]!.lost[side])}`;
    for (const p of series.slice(1)) d += `H${x(p.time)}V${y(p.lost[side])}`;
    return `${d}H${x(end)}`;
  };
  const labelsFit = Math.abs(y(final.attacker) - y(final.defender)) >= LABEL_CLEARANCE;

  const nearest = (px: number) => {
    const t = ((px - LEFT) / Math.max(1, plotW)) * end;
    let best = 0;
    series.forEach((p, i) => {
      if (Math.abs(p.time - t) < Math.abs(series[best]!.time - t)) best = i;
    });
    return best;
  };
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.ownerSVGElement!.getBoundingClientRect();
    setAt(nearest(e.clientX - rect.left));
  };
  const onKey = (e: KeyboardEvent<SVGSVGElement>) => {
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const step = e.key === "ArrowRight" ? 1 : -1;
      setAt((i) => Math.min(series.length - 1, Math.max(0, (i ?? (step > 0 ? -1 : series.length)) + step)));
    } else if (e.key === "Escape") setAt(null);
  };
  const point = at === null ? null : series[at];
  const values = point ? lossesAt(series, point.time) : null;

  return (
    <>
      <div className="chart-legend">
        {SIDES.map((side) => (
          <LegendItem key={side} line color={SIDE_COLOR[side]} label={`${ROLE[side]}: ${final[side]} lost`} />
        ))}
      </div>
      <div className="chart-box" ref={box}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            viewBox={`0 0 ${width} ${height}`}
            tabIndex={0}
            role="img"
            aria-label={`Platforms lost over the run: attacker ${final.attacker}, defender ${final.defender}. Use the left and right arrow keys to step through the moments losses changed.`}
            onKeyDown={onKey}
            onBlur={() => setAt(null)}
          >
            {yTicks.map((v) => (
              <g key={v}>
                <line x1={LEFT} x2={LEFT + plotW} y1={y(v)} y2={y(v)} className={v === 0 ? "axis-line" : "grid-line"} />
                <text x={LEFT - 6} y={y(v)} textAnchor="end" dominantBaseline="central" className="axis-label">
                  {v.toLocaleString("en-US")}
                </text>
              </g>
            ))}
            {ticks.map((t, k) => (
              <text key={t} x={x(t)} y={TOP + PLOT_H + 16} textAnchor={k === 0 ? "start" : "middle"} className="axis-label">
                {formatHOffset(t)}
              </text>
            ))}
            {record.outcome && <line x1={x(record.outcome.time)} x2={x(record.outcome.time)} y1={TOP} y2={TOP + PLOT_H} className="marker-line" />}
            {SIDES.map((side) => (
              <path key={side} d={path(side)} fill="none" stroke={SIDE_COLOR[side]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
            ))}
            {SIDES.map((side) => (
              <g key={side}>
                <circle cx={x(end)} cy={y(final[side])} r={4} fill={SIDE_COLOR[side]} style={{ stroke: "var(--panel)" }} strokeWidth={2} />
                {labelsFit && (
                  <text x={x(end) + 10} y={y(final[side])} dominantBaseline="central" className="axis-label strong">
                    {ROLE[side]} {final[side]}
                  </text>
                )}
              </g>
            ))}
            {point && values && (
              <g>
                <line x1={x(point.time)} x2={x(point.time)} y1={TOP} y2={TOP + PLOT_H} className="crosshair" />
                {SIDES.map((side) => (
                  <circle key={side} cx={x(point.time)} cy={y(values[side])} r={4} fill={SIDE_COLOR[side]} style={{ stroke: "var(--panel)" }} strokeWidth={2} />
                ))}
              </g>
            )}
            {/* The crosshair's hit area: the whole plot. */}
            <rect x={LEFT} y={TOP} width={plotW} height={PLOT_H} fill="transparent" onPointerMove={onMove} onPointerLeave={() => setAt(null)} />
          </svg>
        )}
        {point && values && (
          <Tooltip x={x(point.time)} y={TOP + PLOT_H + AXIS_H} width={width}>
            <div className="tip-title">By {formatSimTime(point.time)}</div>
            {SIDES.map((side) => (
              <TipRow key={side} color={SIDE_COLOR[side]} value={values[side]} label={`${ROLE[side].toLowerCase()} platforms lost`} />
            ))}
          </Tooltip>
        )}
      </div>
      <details className="table-view">
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th>By</th>
              <th className="num">Attacker lost</th>
              <th className="num">Defender lost</th>
            </tr>
          </thead>
          <tbody>
            {series.map((p) => (
              <tr key={p.time}>
                <td className="num">{formatSimTime(p.time)}</td>
                <td className="num">{p.lost.attacker}</td>
                <td className="num">{p.lost.defender}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

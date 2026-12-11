import { SIDES, type SideId } from "@whatifsim/sim";
import { useState } from "react";
import { SIDE_COLOR, TipRow, Tooltip, useWidth } from "../report/chartKit";
import { countTicks } from "../report/view";
import type { Spread } from "./stats";

const LABEL_W = 96;
const RIGHT = 110;
const TOP = 8;
const ROW_H = 40;
const BAR_H = 12;
const AXIS_H = 26;

const ROLE: Record<SideId, string> = { attacker: "Attacker", defender: "Defender" };

/** A count from a spread, as a whole number (percentiles fall between runs). */
export const whole = (v: number) => Math.round(v).toLocaleString("en-US");

/**
 * Platforms each side lost per run, over the runs: a line from the fewest to
 * the most, a bar over the middle 80% of runs (10th to 90th percentile), and
 * a tick at the median.
 */
export function LossRangeChart({ lost, brought }: { lost: Record<SideId, Spread>; brought: Record<SideId, number> }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<SideId | null>(null);
  const plotW = Math.max(0, width - LABEL_W - RIGHT);
  const ticks = countTicks(Math.max(1, ...SIDES.map((s) => lost[s].max)));
  const top = ticks.at(-1)!;
  const x = (v: number) => LABEL_W + (v / top) * plotW;
  const height = TOP + SIDES.length * ROW_H + AXIS_H;
  const shown = hover ? lost[hover] : null;

  return (
    <>
      <div className="chart-legend" aria-hidden="true">
        <span className="legend-item">
          <span className="legend-line" style={{ background: "var(--muted)" }} />
          Fewest to most
        </span>
        <span className="legend-item">
          <span className="legend-box" style={{ background: "var(--muted)", width: 14 }} />
          Middle 80% of runs
        </span>
        <span className="legend-item">
          <span className="legend-tick" />
          Median
        </span>
      </div>
      <div className="chart-box" ref={box} onPointerLeave={() => setHover(null)}>
        {width > 0 && (
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Platforms each side lost per run">
            {ticks.map((v) => (
              <line key={v} x1={x(v)} x2={x(v)} y1={TOP} y2={TOP + SIDES.length * ROW_H} className={v === 0 ? "axis-line" : "grid-line"} />
            ))}
            {SIDES.map((side, i) => {
              const s = lost[side];
              const mid = TOP + i * ROW_H + ROW_H / 2;
              const color = SIDE_COLOR[side];
              return (
                <g key={side}>
                  <text x={0} y={mid} dominantBaseline="central" className="axis-label strong">
                    {ROLE[side]}
                  </text>
                  <line x1={x(s.min)} x2={x(s.max)} y1={mid} y2={mid} stroke={color} strokeWidth={2} strokeLinecap="round" />
                  <rect x={x(s.p10)} y={mid - BAR_H / 2} width={Math.max(2, x(s.p90) - x(s.p10))} height={BAR_H} rx={3} fill={color} className={hover === side ? "mark active" : "mark"} />
                  <line x1={x(s.median)} x2={x(s.median)} y1={mid - BAR_H / 2 - 4} y2={mid + BAR_H / 2 + 4} className="median-tick" />
                  <text x={LABEL_W + plotW + 12} y={mid} dominantBaseline="central" className="axis-label">
                    median {whole(s.median)} of {brought[side]}
                  </text>
                  <rect
                    x={0}
                    y={TOP + i * ROW_H}
                    width={width}
                    height={ROW_H}
                    fill="transparent"
                    tabIndex={0}
                    aria-label={`${ROLE[side]}: median ${whole(s.median)} platforms lost of ${brought[side]}; 8 runs in 10 between ${whole(s.p10)} and ${whole(s.p90)}; fewest ${s.min}, most ${s.max}`}
                    onPointerEnter={() => setHover(side)}
                    onFocus={() => setHover(side)}
                    onBlur={() => setHover(null)}
                  />
                </g>
              );
            })}
            {ticks.map((v, k) => (
              <text key={v} x={x(v)} y={TOP + SIDES.length * ROW_H + 16} textAnchor={k === 0 ? "start" : "middle"} className="axis-label">
                {v}
              </text>
            ))}
          </svg>
        )}
        {hover && shown && (
          <Tooltip x={x(shown.median)} y={TOP + (SIDES.indexOf(hover) + 1) * ROW_H} width={width}>
            <div className="tip-title">{ROLE[hover]}: platforms lost per run</div>
            <TipRow color={SIDE_COLOR[hover]} value={whole(shown.median)} label={`median, of ${brought[hover]}`} />
            <div className="tip-note">
              8 runs in 10: {whole(shown.p10)} to {whole(shown.p90)}
              <br />
              Fewest {shown.min}, most {shown.max}
            </div>
          </Tooltip>
        )}
      </div>
      <details className="table-view">
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th>Side</th>
              <th className="num">Fewest</th>
              <th className="num">10th percentile</th>
              <th className="num">Median</th>
              <th className="num">90th percentile</th>
              <th className="num">Most</th>
              <th className="num">In the theater</th>
            </tr>
          </thead>
          <tbody>
            {SIDES.map((side) => (
              <tr key={side}>
                <td>{ROLE[side]}</td>
                <td className="num">{lost[side].min}</td>
                <td className="num">{whole(lost[side].p10)}</td>
                <td className="num">{whole(lost[side].median)}</td>
                <td className="num">{whole(lost[side].p90)}</td>
                <td className="num">{lost[side].max}</td>
                <td className="num">{brought[side]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}

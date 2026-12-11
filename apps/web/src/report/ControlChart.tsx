import type { SideId } from "@whatifsim/sim";
import { useState } from "react";
import { formatHOffset, formatSimTime } from "../run/format";
import { duration } from "../run/objectives";
import { CONTESTED_COLOR, LegendItem, PLOT_INSET, SIDE_COLOR, TipRow, Tooltip, useWidth } from "./chartKit";
import type { ControlSpan, RunRecord } from "./record";
import { spanEnd, timeTicks } from "./view";

const LABEL_W = PLOT_INSET.left;
const RIGHT = PLOT_INSET.right;
const TOP = 24;
const ROW_H = 28;
const BAR_H = 16;
const AXIS_H = 26;
/** Gap between touching spans, px: the surface shows through. */
const GAP = 2;

const ROLE: Record<SideId, string> = { attacker: "attacker", defender: "defender" };

function spanColor(s: ControlSpan): string {
  return s.contested ? CONTESTED_COLOR : SIDE_COLOR[s.holder];
}

/** Who holds it at the end, for the label after its strip. */
function endText(s: ControlSpan): string {
  return s.contested ? "Contested" : s.holder === "attacker" ? "Attacker" : "Defender";
}

function spanText(s: ControlSpan): string {
  return s.contested ? `Contested (held by the ${ROLE[s.holder]})` : `Held by the ${ROLE[s.holder]}`;
}

/** Who held each objective over the run: one strip per objective along the run's time, with the outcome marked. */
export function ControlChart({ record }: { record: Pick<RunRecord, "objectives" | "time" | "outcome"> }) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<{ objective: number; span: number } | null>(null);
  const end = Math.max(record.time, 1);
  const plotW = Math.max(0, width - LABEL_W - RIGHT);
  const x = (t: number) => LABEL_W + (Math.min(t, end) / end) * plotW;
  const height = TOP + record.objectives.length * ROW_H + AXIS_H;
  const ticks = timeTicks(end, Math.max(2, Math.floor(plotW / 72)));
  const outcomeX = record.outcome ? x(record.outcome.time) : null;
  const shown = hover && record.objectives[hover.objective];
  const shownSpan = shown && hover ? shown.spans[hover.span] : null;

  return (
    <>
      <div className="chart-legend" aria-hidden="true">
        <LegendItem color={SIDE_COLOR.attacker} label="Held by the attacker" />
        <LegendItem color={SIDE_COLOR.defender} label="Held by the defender" />
        <LegendItem color={CONTESTED_COLOR} label="Contested: both sides inside" />
      </div>
      <div className="chart-box" ref={box} onPointerLeave={() => setHover(null)}>
        {width > 0 && (
          <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="group" aria-label="Who held each objective over the run">
            {ticks.map((t) => (
              <line key={t} x1={x(t)} x2={x(t)} y1={TOP - 4} y2={height - AXIS_H} className="grid-line" />
            ))}
            {record.objectives.map((o, i) => {
              const y = TOP + i * ROW_H + (ROW_H - BAR_H) / 2;
              return (
                <g key={o.id}>
                  <text x={0} y={y + BAR_H / 2} dominantBaseline="central" className="axis-label strong">
                    {o.name.length > 16 ? `${o.name.slice(0, 15)}…` : o.name}
                    <title>{o.name}</title>
                  </text>
                  <text x={x(end) + 10} y={y + BAR_H / 2} dominantBaseline="central" className="axis-label">
                    {endText(o.spans.at(-1)!)}
                  </text>
                  {o.spans.map((s, j) => {
                    const x0 = x(s.from) + (j > 0 ? GAP / 2 : 0);
                    const x1 = x(spanEnd(o.spans, j, end)) - (j < o.spans.length - 1 ? GAP / 2 : 0);
                    const to = spanEnd(o.spans, j, end);
                    const active = hover?.objective === i && hover.span === j;
                    return (
                      <g key={j}>
                        <rect x={x0} y={y} width={Math.max(1, x1 - x0)} height={BAR_H} rx={3} fill={spanColor(s)} className={active ? "mark active" : "mark"} />
                        {/* The hit target: the whole row's height, so the pointer need not land on the bar. */}
                        <rect
                          x={x0}
                          y={TOP + i * ROW_H}
                          width={Math.max(6, x1 - x0)}
                          height={ROW_H}
                          fill="transparent"
                          tabIndex={0}
                          aria-label={`${o.name}: ${spanText(s)}, ${formatHOffset(s.from)} to ${formatHOffset(to)}`}
                          onPointerEnter={() => setHover({ objective: i, span: j })}
                          onFocus={() => setHover({ objective: i, span: j })}
                          onBlur={() => setHover(null)}
                        />
                      </g>
                    );
                  })}
                </g>
              );
            })}
            <line x1={LABEL_W} x2={LABEL_W + plotW} y1={height - AXIS_H} y2={height - AXIS_H} className="axis-line" />
            {ticks.map((t, k) => (
              <text key={t} x={x(t)} y={height - AXIS_H + 16} textAnchor={k === 0 ? "start" : "middle"} className="axis-label">
                {formatHOffset(t)}
              </text>
            ))}
            {outcomeX !== null && record.outcome && (
              <g>
                <line x1={outcomeX} x2={outcomeX} y1={TOP - 8} y2={height - AXIS_H} className="marker-line" />
                <text x={outcomeX} y={TOP - 12} textAnchor={outcomeX > width - RIGHT - 70 ? "end" : "middle"} className="axis-label strong">
                  {record.outcome.winner === "attacker" ? "Attacker wins" : "Defender wins"} {formatHOffset(record.outcome.time)}
                </text>
              </g>
            )}
          </svg>
        )}
        {shown && shownSpan && hover && (
          <Tooltip
            x={(x(shownSpan.from) + x(spanEnd(shown.spans, hover.span, end))) / 2}
            y={TOP + hover.objective * ROW_H + ROW_H + 4}
            width={width}
          >
            <div className="tip-title">{shown.name}</div>
            <TipRow color={spanColor(shownSpan)} value={spanText(shownSpan)} label="" />
            <div className="tip-note">
              {formatSimTime(shownSpan.from)} to {formatSimTime(spanEnd(shown.spans, hover.span, end))} (
              {duration(spanEnd(shown.spans, hover.span, end) - shownSpan.from)})
            </div>
          </Tooltip>
        )}
      </div>
      <details className="table-view">
        <summary>Show as a table</summary>
        <table>
          <thead>
            <tr>
              <th>Objective</th>
              <th>From</th>
              <th>To</th>
              <th>Who held it</th>
            </tr>
          </thead>
          <tbody>
            {record.objectives.flatMap((o) =>
              o.spans.map((s, j) => (
                <tr key={`${o.id}-${j}`}>
                  <td>{o.name}</td>
                  <td className="num">{formatSimTime(s.from)}</td>
                  <td className="num">{formatSimTime(spanEnd(o.spans, j, end))}</td>
                  <td>{spanText(s)}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </details>
    </>
  );
}

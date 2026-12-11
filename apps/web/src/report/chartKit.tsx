import type { SideId } from "@whatifsim/sim";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { simClient } from "../run/simClient";
import { useRunStore } from "../state/runStore";

/*
 * Pieces the report's charts share: their colors, the width they have, a
 * tooltip, and keeping the run's record up to date while the report is open.
 */

/**
 * Each side's color, as on the globe; checked for colour-blind separation on
 * the panel surface (#141a21). Contested is a neutral grey: a state, not a
 * third side.
 */
export const SIDE_COLOR: Record<SideId, string> = { attacker: "#e8743b", defender: "#3fa7d6" };
export const CONTESTED_COLOR = "#6b7682";
export const SURFACE = "#141a21";

/** The report's charts share one time axis: the same insets, so a moment lines up from chart to chart. */
export const PLOT_INSET = { left: 120, right: 96 } as const;

/** Keep the run's record fresh while the report is open: ask for it when the run has moved on, at most once a second. */
export function useReportFeed(): void {
  useEffect(() => {
    let last: { runId: number | null; time: number; log: unknown } | null = null;
    const ask = () => {
      const s = useRunStore.getState();
      if (!s.snapshot) return;
      if (s.report && last && last.runId === s.runId && last.time === s.snapshot.time && last.log === s.log) return;
      last = { runId: s.runId, time: s.snapshot.time, log: s.log };
      simClient.requestReport();
    };
    ask();
    const id = setInterval(ask, 1000);
    return () => clearInterval(id);
  }, []);
}

/** The width an element has, kept up to date as it is resized; 0 until it is laid out. */
export function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(Math.floor(el.getBoundingClientRect().width));
    const observer = new ResizeObserver(([entry]) => entry && setWidth(Math.floor(entry.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/** A tooltip at (x, y) in its chart's box, above the point, kept inside the box. */
export function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  const TIP_W = 220;
  const left = Math.min(Math.max(0, x - TIP_W / 2), Math.max(0, width - TIP_W));
  return (
    <div className="chart-tooltip" style={{ left, top: y, width: TIP_W }} role="status">
      {children}
    </div>
  );
}

/** A tooltip row: the value first and strong, then what it is, keyed by a short line of its color. */
export function TipRow({ color, value, label }: { color?: string; value: ReactNode; label: ReactNode }) {
  return (
    <div className="tip-row">
      {color && <span className="line-key" style={{ background: color }} aria-hidden="true" />}
      <strong>{value}</strong> <span>{label}</span>
    </div>
  );
}

/** A legend entry: a swatch (a box for bars, a line for lines) and its name. */
export function LegendItem({ color, label, line = false }: { color: string; label: ReactNode; line?: boolean }) {
  return (
    <span className="legend-item">
      <span className={line ? "legend-line" : "legend-box"} style={{ background: color }} aria-hidden="true" />
      {label}
    </span>
  );
}

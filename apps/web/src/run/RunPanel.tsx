import type { SimEvent } from "@whatifsim/sim";
import { useEffect } from "react";
import { useRunStore } from "../state/runStore";
import { currentGrid, useScenarioStore } from "../state/scenarioStore";
import { createDemoWorld } from "./demoScenario";
import { formatSimTime } from "./format";
import { simClient } from "./simClient";
import { TimeControls } from "./TimeControls";

export function RunPanel() {
  const hasRun = useRunStore((s) => s.snapshot !== null);
  const error = useRunStore((s) => s.error);
  const targetArea = useScenarioStore((s) => s.targetArea);
  useSpaceToPlay();

  const start = () => simClient.start(createDemoWorld(targetArea ?? undefined), currentGrid(useScenarioStore.getState()));

  return (
    <>
      <h1>Live run</h1>
      <p>Watch the operation play out at sped-up time. Pause at any moment; the outcome does not depend on speed or pauses.</p>
      <button type="button" className="btn" onClick={start}>
        {hasRun ? "Restart demo run" : "Start demo run"}
      </button>
      <p className="hint">
        Demo units only{targetArea ? ", placed in your target area" : " (draw a target area in the Editor to place them there)"}. Real forces, orders and combat
        arrive in milestones 2 and 4.
      </p>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <TimeControls />
      <EventLog />
    </>
  );
}

function EventLog() {
  const log = useRunStore((s) => s.log);
  const units = useRunStore((s) => s.snapshot?.units);
  if (log.length === 0) return null;
  const nameOf = (id: unknown) => units?.find((u) => u.id === id)?.name ?? String(id);
  return (
    <section aria-label="Event log">
      <h2>Events</h2>
      <ol className="event-log">
        {log
          .slice(-50)
          .reverse()
          .map((e, i) => (
            <li key={`${e.tick}-${log.length - i}`}>
              <span className="mono">{formatSimTime(e.time)}</span> {describeEvent(e, nameOf)}
            </li>
          ))}
      </ol>
    </section>
  );
}

function describeEvent(e: SimEvent, nameOf: (id: unknown) => string): string {
  switch (e.type) {
    case "arrived":
      return `${nameOf(e.payload?.unit)} reached its destination`;
    default:
      return e.type;
  }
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

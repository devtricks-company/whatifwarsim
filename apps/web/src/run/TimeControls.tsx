import { useRunStore } from "../state/runStore";
import { SPEEDS } from "../workers/protocol";
import { formatSimTime, formatSpeed } from "./format";
import { simClient } from "./simClient";

export function TimeControls() {
  const snapshot = useRunStore((s) => s.snapshot);
  const speed = useRunStore((s) => s.speed);
  const disabled = !snapshot;
  const running = snapshot?.running ?? false;

  return (
    <section className="time-controls" aria-label="Time controls">
      <div className="sim-clock mono" title="Simulated time since H-hour">
        {formatSimTime(snapshot?.time ?? 0)}
      </div>
      <div className="row">
        <button type="button" className="btn primary" disabled={disabled} onClick={running ? simClient.pause : simClient.play}>
          {running ? "Pause" : "Play"}
        </button>
        <button
          type="button"
          className="btn"
          disabled={disabled || running}
          onClick={simClient.stepOnce}
          title="Advance one simulation tick while paused"
        >
          Step +{snapshot?.tickSeconds ?? 5} s
        </button>
      </div>
      <div className="speeds" role="group" aria-label="Speed (simulated seconds per real second)">
        {SPEEDS.map((s) => (
          <button key={s} type="button" className="speed" aria-pressed={s === speed} onClick={() => simClient.setSpeed(s)}>
            {formatSpeed(s)}
          </button>
        ))}
      </div>
    </section>
  );
}

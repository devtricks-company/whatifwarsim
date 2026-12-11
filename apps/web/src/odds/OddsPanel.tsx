import { SIDES } from "@whatifsim/sim";
import { doctrineFor } from "../run/simRules";
import { SIDE_ROLE } from "../scenario/countries";
import { NO_OBJECTIVES, RUN_COUNTS, useOddsStale, useOddsStore } from "../state/oddsStore";
import { useForceProblems, usePlanProblems, useScenarioStore } from "../state/scenarioStore";
import type { PlayerSides } from "./batch";
import { percent } from "../report/view";
import { poolSize } from "./runners";

export const PLAYER_SIDES: readonly { id: PlayerSides; label: string; detail: string }[] = [
  {
    id: "planThenComputer",
    label: "Plan, then the computer",
    detail: "Its units follow the plan; the computer gives orders to those with none, by the side's doctrine, as when you hand it over in a run.",
  },
  {
    id: "planOnly",
    label: "Plan only",
    detail: "Its units follow the plan, and wait where they are once they have no orders left.",
  },
];

/** The odds' controls: how many runs, how the sides the player plays are played, and running or stopping a batch. */
export function OddsPanel() {
  const runCount = useOddsStore((s) => s.runCount);
  const players = useOddsStore((s) => s.players);
  const status = useOddsStore((s) => s.status);
  const done = useOddsStore((s) => s.runs.length);
  const total = useOddsStore((s) => s.total);
  const basis = useOddsStore((s) => s.basis);
  const error = useOddsStore((s) => s.error);
  const kept = useOddsStore((s) => s.kept);
  const { setRunCount, setPlayers, start, stop, keep, dropKept } = useOddsStore.getState();
  const sides = useScenarioStore((s) => s.sides);
  const objectives = useScenarioStore((s) => s.objectives.length);
  const problems = useForceProblems().length;
  const planProblems = usePlanProblems().length;
  const stale = useOddsStale();
  const running = status === "running";
  const played = SIDES.filter((side) => sides[side].controller === "player");
  const blocked = problems + planProblems > 0 || objectives === 0;
  const choice = PLAYER_SIDES.find((p) => p.id === players)!;

  return (
    <>
      <p>
        Plays the scenario as it is now in the Editor and Planner to its outcome many times over, each run with its own random draws, and counts who
        wins.
      </p>
      <h2>Runs</h2>
      <div className="choices five" role="group" aria-label="How many runs">
        {RUN_COUNTS.map((n) => (
          <button key={n} type="button" className="choice" aria-pressed={n === runCount} disabled={running} onClick={() => setRunCount(n)}>
            {n}
          </button>
        ))}
      </div>
      <h2>Sides you play</h2>
      {played.length === 0 ? (
        <p className="hint">The computer plays both sides in this scenario, by their doctrines.</p>
      ) : (
        <>
          <p className="hint">
            No one gives the {played.map((side) => SIDE_ROLE[side].toLowerCase()).join(" or the ")}'s orders in these runs. With the computer, it plays by{" "}
            {played.map((side) => doctrineFor(side, sides[side].doctrine).name).join(" and ")} (set in the Editor).
          </p>
          <div className="choices two" role="group" aria-label="How the sides you play are played">
            {PLAYER_SIDES.map((p) => (
              <button key={p.id} type="button" className="choice" aria-pressed={p.id === players} disabled={running} onClick={() => setPlayers(p.id)}>
                {p.label}
              </button>
            ))}
          </div>
          <p className="hint">{choice.detail}</p>
        </>
      )}
      {running ? (
        <div className="odds-progress" role="status">
          <progress max={total} value={done} aria-label="Runs done" />
          <span>
            {done} of {total} runs
          </span>
          <button type="button" className="btn" onClick={stop}>
            Stop
          </button>
        </div>
      ) : (
        <button type="button" className="btn primary" disabled={blocked} onClick={start}>
          Run {runCount} times
        </button>
      )}
      {objectives === 0 && <p className="warning">{NO_OBJECTIVES}</p>}
      {problems > 0 && (
        <p className="warning">
          The forces have {problems === 1 ? "a problem" : `${problems} problems`} to fix in the Editor before the scenario can be run.
        </p>
      )}
      {planProblems > 0 && (
        <p className="warning">
          The plans have {planProblems === 1 ? "a problem" : `${planProblems} problems`} to fix in the Planner before the scenario can be run.
        </p>
      )}
      {stale && !running && <p className="warning">The scenario has changed since these odds were worked out: run them again to bring them up to date.</p>}
      {basis && !stale && !running && basis.played.length > 0 && basis.players !== players && (
        <p className="hint">These odds were worked out with "{PLAYER_SIDES.find((p) => p.id === basis.players)!.label}": run them again for this choice.</p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <h2>Compare</h2>
      {kept ? (
        <div className="kept-odds">
          <p>
            Kept: {kept.basis.title || "this scenario"}, {kept.runs.length} runs, the attacker won{" "}
            {percent(kept.runs.filter((r) => r.outcome.winner === "attacker").length / kept.runs.length)}.{" "}
            <button type="button" className="link" onClick={dropKept}>
              Drop
            </button>
          </p>
        </div>
      ) : null}
      {basis && done > 0 && (status === "done" || status === "stopped") && kept?.basis !== basis && (
        <button type="button" className="btn" onClick={keep}>
          {kept ? "Keep these odds instead" : "Keep these odds to compare"}
        </button>
      )}
      <p className="hint">
        {kept
          ? kept.basis === basis
            ? "Now change the plan or an assumption and run the odds again: the report compares the two."
            : "The report compares the latest odds with the kept ones."
          : "Keep a batch of odds, change the plan or an assumption, and run them again: the report compares the two, run by run when the seed is the same."}
      </p>
      <p className="hint">
        Runs {poolSize()} at a time in the background. Run 1 uses the scenario's own random draws, and each other run its own, so the same scenario
        always gives the same odds.
      </p>
    </>
  );
}

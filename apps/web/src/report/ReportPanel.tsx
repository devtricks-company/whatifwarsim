import { formatHOffset } from "../run/format";
import { countryName } from "../scenario/countries";
import { useAppStore } from "../state/appStore";
import { useRunStore } from "../state/runStore";
import { REPORT_SECTIONS } from "./ReportView";

export function ReportPanel() {
  const hasRun = useRunStore((s) => s.snapshot !== null);
  const title = useRunStore((s) => s.title);
  const sides = useRunStore((s) => s.sides);
  const time = useRunStore((s) => s.snapshot?.time ?? 0);
  const running = useRunStore((s) => s.snapshot?.running ?? false);
  const outcome = useRunStore((s) => s.snapshot?.victory?.outcome ?? null);
  const hasObjectives = useRunStore((s) => (s.report?.objectives.length ?? 0) > 0);
  const setStage = useAppStore((s) => s.setStage);

  return (
    <>
      <h1>After-action report</h1>
      <p>What happened in the latest run: who held the ground and when, what each side lost, and the key events. It follows the run as it plays.</p>
      {!hasRun ? (
        <p className="hint">No run yet: start one in the Run tab.</p>
      ) : (
        <>
          <dl className="facts">
            {title && (
              <>
                <dt>Scenario</dt>
                <dd>{title}</dd>
              </>
            )}
            <dt>Attacker</dt>
            <dd>{sides.attacker.country ? countryName(sides.attacker.country) : "No country"}</dd>
            <dt>Defender</dt>
            <dd>{sides.defender.country ? countryName(sides.defender.country) : "No country"}</dd>
            <dt>Run</dt>
            <dd>
              {outcome
                ? `${outcome.winner === "attacker" ? "Attacker" : "Defender"} won at ${formatHOffset(outcome.time)}`
                : `${running ? "Playing" : "Paused"}, ${formatHOffset(time)}`}
            </dd>
          </dl>
          <nav aria-label="Report sections">
            <h2>Sections</h2>
            <ul className="section-links">
              {REPORT_SECTIONS.filter((s) => hasObjectives || s.id !== "report-control").map((s) => (
                <li key={s.id}>
                  <button type="button" className="link" onClick={() => document.getElementById(s.id)?.scrollIntoView({ behavior: "smooth", block: "start" })}>
                    {s.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>
        </>
      )}
      <button type="button" className="btn" onClick={() => setStage("run")}>
        {hasRun ? "Back to the run" : "Go to the Run tab"}
      </button>
      <p className="hint">Odds across many runs of the same plan come next, in this tab.</p>
    </>
  );
}

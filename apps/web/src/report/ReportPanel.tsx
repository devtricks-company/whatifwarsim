import { AssumptionsPanel } from "../assumptions/AssumptionsPanel";
import { OddsPanel } from "../odds/OddsPanel";
import { formatHOffset } from "../run/format";
import { countryName } from "../scenario/countries";
import { ENGINE_VERSION } from "@whatifsim/sim";
import { useAppStore, type ReportView } from "../state/appStore";
import { useLibraryStore } from "../state/libraryStore";
import { useOddsStore } from "../state/oddsStore";
import { useRunStore } from "../state/runStore";
import { saveReportHtml } from "./exportReport";
import { REPORT_SECTIONS } from "./ReportView";

const VIEWS: readonly { id: ReportView; label: string }[] = [
  { id: "run", label: "Latest run" },
  { id: "odds", label: "Odds" },
  { id: "assumptions", label: "Assumptions" },
];

export function ReportPanel() {
  const view = useAppStore((s) => s.reportView);
  const setView = useAppStore((s) => s.setReportView);
  return (
    <>
      <h1>Report</h1>
      <div className="choices report-switch" role="group" aria-label="What to show">
        {VIEWS.map((v) => (
          <button key={v.id} type="button" className="choice" aria-pressed={v.id === view} onClick={() => setView(v.id)}>
            {v.label}
          </button>
        ))}
      </div>
      {view === "run" ? <RunReportPanel /> : view === "odds" ? <OddsPanel /> : <AssumptionsPanel />}
      <ReportActions view={view} />
    </>
  );
}

const REPORT_NAME: Record<ReportView, string> = { run: "report", odds: "odds", assumptions: "assumptions" };

/** Print the report shown, or save it as an HTML file. */
function ReportActions({ view }: { view: ReportView }) {
  const runTitle = useRunStore((s) => s.title);
  const hasRun = useRunStore((s) => s.snapshot !== null && s.report !== null);
  const oddsTitle = useOddsStore((s) => s.basis?.title ?? "");
  const hasOdds = useOddsStore((s) => s.basis !== null && s.runs.length > 0);
  const name = useLibraryStore((s) => s.current.name.trim());
  const ready = view === "run" ? hasRun : view === "odds" ? hasOdds : true;
  const title = view === "run" ? runTitle : view === "odds" ? oddsTitle : name;
  return (
    <section aria-label="Print or save" className="report-actions">
      <h2>Print or save</h2>
      <div className="row">
        <button type="button" className="btn" disabled={!ready} onClick={() => window.print()}>
          Print…
        </button>
        <button type="button" className="btn" disabled={!ready} onClick={() => saveReportHtml(title || name, REPORT_NAME[view], ENGINE_VERSION)}>
          Save as HTML
        </button>
      </div>
      <p className="hint">
        {ready
          ? "Prints the report shown, or saves it as one file that opens in any browser: the charts as they are now, with every table shown."
          : "Nothing to print or save yet."}
      </p>
    </section>
  );
}

/** The latest run's facts, links to the report's sections, and the way back to the run. */
function RunReportPanel() {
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
    </>
  );
}

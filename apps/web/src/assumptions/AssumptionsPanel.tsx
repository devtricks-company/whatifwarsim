import { useScenarioStore } from "../state/scenarioStore";
import { groupSectionId } from "./AssumptionsView";
import { CONFIDENCES, useAssumptions, withUnit } from "./useAssumptions";

/** The Report stage's panel for the assumptions: how many numbers and how sure the data is of them, what the scenario changes, and links to the groups. */
export function AssumptionsPanel() {
  const { groups, rows, byConfidence, unused } = useAssumptions();
  const reset = useScenarioStore((s) => s.resetAssumption);
  const changed = groups.flatMap((g) => g.records.flatMap((r) => r.rows.filter((row) => row.changed).map((row) => ({ record: r.name, row }))));
  const sure = CONFIDENCES.filter((c) => byConfidence[c] > 0).map((c) => `${byConfidence[c]} ${c}`);

  return (
    <>
      <p>
        The numbers behind every run of this scenario. Change any of them for this scenario alone: runs and odds use the new value, and the data stays
        as it is.
      </p>
      <dl className="facts">
        <dt>Numbers used</dt>
        <dd>{rows.length}</dd>
        <dt>Confidence</dt>
        <dd>{sure.join(", ") || "None"}</dd>
        <dt>Changed here</dt>
        <dd>{changed.length === 0 ? "None" : changed.length}</dd>
      </dl>
      {changed.length > 0 && (
        <section aria-label="Changed numbers">
          <h2>Changed</h2>
          <ul className="changed-list">
            {changed.map(({ record, row }) => (
              <li key={row.key}>
                <span className="changed-what">
                  {record}: {row.label.charAt(0).toLowerCase()}
                  {row.label.slice(1)}
                </span>
                <span className="changed-values">
                  {withUnit(row.base, row.unit)} → {withUnit(row.value, row.unit)}{" "}
                  <button type="button" className="link" onClick={() => reset(row.ref)} aria-label={`Reset ${record}: ${row.label}`}>
                    Reset
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {unused.length > 0 && (
        <p className="warning">
          {unused.length === 1 ? "One change is" : `${unused.length} changes are`} for numbers of forces no longer in the scenario, so{" "}
          {unused.length === 1 ? "it does" : "they do"} nothing.{" "}
          <button type="button" className="link" onClick={() => unused.forEach((ref) => reset(ref))}>
            Drop {unused.length === 1 ? "it" : "them"}
          </button>
        </p>
      )}
      {changed.length + unused.length > 0 && (
        <button type="button" className="btn" onClick={() => reset()}>
          Back to the data's values
        </button>
      )}
      <nav aria-label="Assumption groups">
        <h2>Groups</h2>
        <ul className="section-links">
          {groups.map((g) => (
            <li key={g.id}>
              <button
                type="button"
                className="link"
                onClick={() => document.getElementById(groupSectionId(g.id))?.scrollIntoView({ behavior: "smooth", block: "start" })}
              >
                {g.label} ({g.records.reduce((n, r) => n + r.rows.length, 0)})
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <p className="hint">
        A run already under way keeps the numbers it started with. Odds run before a change are marked out of date. Save the scenario in the Library
        to keep its changes.
      </p>
    </>
  );
}

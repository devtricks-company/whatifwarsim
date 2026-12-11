import { describeAssumption } from "../assumptions/list";
import type { Assumption } from "../assumptions/overrides";
import { withUnit } from "../assumptions/useAssumptions";
import { useAppStore } from "../state/appStore";

/*
 * Notes every report carries, so a printed or exported report stands on its
 * own: the numbers its runs changed from the data, and what its results are
 * (and are not).
 */

/** "Played with these numbers changed from the data: …", or nothing when none were changed. */
export function ChangedNumbers({ assumptions }: { assumptions: readonly Assumption[] }) {
  if (assumptions.length === 0) return null;
  const changes = assumptions.map(describeAssumption);
  return (
    <div className="changed-numbers">
      <p>
        Played with {changes.length === 1 ? "this number" : "these numbers"} changed from the data
        <span className="screen-only">
          {" "}
          (
          <button type="button" className="link" onClick={() => useAppStore.getState().setReportView("assumptions")}>
            see the assumptions
          </button>
          )
        </span>
        :
      </p>
      <ul>
        {changes.map((c) => (
          <li key={c.key}>
            {c.record}: {c.label.charAt(0).toLowerCase()}
            {c.label.slice(1)}, <strong>{withUnit(c.value, c.unit)}</strong>
            {c.base !== undefined && <span className="was"> (data: {withUnit(c.base, c.unit)})</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What the results are, at the foot of every report. */
export function Disclaimer({ generic }: { generic: boolean }) {
  return (
    <footer className="report-disclaimer" aria-label="About these results">
      <h2>About these results</h2>
      <p>
        WhatIfSim is a simplified model of combat. Its results follow from the numbers listed under Assumptions (speeds, ranges, kill chances,
        doctrines and the rest) and from its random draws: other numbers or other draws give other results.{" "}
        {generic
          ? "The forces here use generic placeholder data that describes no real system and no real country's forces."
          : "The real equipment's specifications and counts come from the public sources cited with each record, and many are estimates: each number's confidence is listed with it. Kill chances, and the models of combat, detection and supply, are WhatIfSim's own estimates: no public source gives them."}{" "}
        Use the results to explore how a plan depends on its assumptions, not to predict real events or to make real decisions.
      </p>
    </footer>
  );
}

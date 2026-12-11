import type { Confidence, Source } from "@whatifsim/data";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { Disclaimer } from "../report/ReportNotes";
import { useScenarioStore } from "../state/scenarioStore";
import type { AssumptionGroup, AssumptionRecord, AssumptionRow } from "./list";
import { assumptionProblem } from "./overrides";
import { CONFIDENCE_TEXT, CONFIDENCES, useAssumptions, withUnit } from "./useAssumptions";

/** Id of a group's section, for the panel's links. */
export function groupSectionId(id: string): string {
  return `assumptions-${id}`;
}

interface Filter {
  query: string;
  confidence: Confidence | "all";
  changedOnly: boolean;
}

/** The groups with only the numbers the filter lets through (a record or group left with none is left out). */
export function filterGroups(groups: readonly AssumptionGroup[], f: Filter): AssumptionGroup[] {
  const q = f.query.trim().toLowerCase();
  const out: AssumptionGroup[] = [];
  for (const g of groups) {
    const records: AssumptionRecord[] = [];
    for (const r of g.records) {
      const whole = q === "" || g.label.toLowerCase().includes(q) || r.name.toLowerCase().includes(q) || r.id.includes(q);
      const rows = r.rows.filter(
        (row) =>
          (whole || row.label.toLowerCase().includes(q)) &&
          (f.confidence === "all" || row.confidence === f.confidence) &&
          (!f.changedOnly || row.changed),
      );
      if (rows.length > 0) records.push({ ...r, rows });
    }
    if (records.length > 0) out.push({ ...g, records });
  }
  return out;
}

/** The scenario's assumptions, in the space the globe takes in the other stages. */
export function AssumptionsView() {
  const { groups, rows, changed, allGeneric } = useAssumptions();
  const [query, setQuery] = useState("");
  const [confidence, setConfidence] = useState<Confidence | "all">("all");
  const [changedOnly, setChangedOnly] = useState(false);
  // The number being changed; after a change, the one whose button gets the focus back.
  const [editing, setEditing] = useState<string | null>(null);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  const shown = useMemo(() => filterGroups(groups, { query, confidence, changedOnly }), [groups, query, confidence, changedOnly]);
  const count = shown.reduce((n, g) => n + g.records.reduce((m, r) => m + r.rows.length, 0), 0);

  return (
    <div className="report-view">
      <article className="report-doc" aria-label="Assumptions">
        <header className="report-header">
          <h1>Assumptions</h1>
          <p>
            Every number the scenario's forces use in a run, with how sure the data is of it and where it comes from. Change one to see how much the
            outcome depends on it: the new value is saved with the scenario and every run of it uses it; the data itself stays as it is.
          </p>
          {allGeneric ? (
            <p className="warning">
              These are generic placeholder figures, not those of any real system: runs show how the scenario plays out under them, not what real
              forces would do.
            </p>
          ) : (
            <p>
              Real equipment&apos;s figures come from the public sources listed with each record, and many are estimates. Kill chances, and the
              models of combat, detection and supply, are WhatIfSim&apos;s own estimates: no public source gives them.
            </p>
          )}
        </header>
        <div className="assumption-filters screen-only" role="search" aria-label="Filter the numbers">
          <label className="filter-field">
            <span>Find</span>
            <input type="search" className="text-input" value={query} placeholder="Tank, range, kill chance…" onChange={(e) => setQuery(e.target.value)} />
          </label>
          <label className="filter-field">
            <span>Confidence</span>
            <select className="text-input" value={confidence} onChange={(e) => setConfidence(e.target.value as Confidence | "all")}>
              <option value="all">Any</option>
              {CONFIDENCES.map((c) => (
                <option key={c} value={c}>
                  {CONFIDENCE_TEXT[c]}
                </option>
              ))}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={changedOnly} onChange={(e) => setChangedOnly(e.target.checked)} />
            Changed only ({changed.length})
          </label>
          <span className="hint filter-count" aria-live="polite">
            {count === rows.length ? `${rows.length} numbers` : `${count} of ${rows.length} numbers`}
          </span>
        </div>
        {shown.length === 0 ? (
          <p className="hint">{changedOnly && changed.length === 0 ? "The scenario changes none of the data's numbers." : "No numbers match."}</p>
        ) : (
          shown.map((g) => <GroupSection key={g.id} group={g} editing={editing} setEditing={setEditing} focusKey={focusKey} setFocusKey={setFocusKey} />)
        )}
        <Disclaimer generic={allGeneric} />
      </article>
    </div>
  );
}

interface EditProps {
  editing: string | null;
  setEditing: (key: string | null) => void;
  focusKey: string | null;
  setFocusKey: (key: string | null) => void;
}

function GroupSection({ group, editing, setEditing, focusKey, setFocusKey }: { group: AssumptionGroup } & EditProps) {
  const withSources = group.records.some((r) => r.rows.some((row) => row.source));
  const columns = withSources ? 5 : 4;
  return (
    <section id={groupSectionId(group.id)} aria-label={group.label} className="report-section">
      <h2>{group.label}</h2>
      <p className="hint section-intro">{group.about}</p>
      <table className="assumption-table">
        <thead>
          <tr>
            <th scope="col">Number</th>
            <th scope="col" className="num">
              Value
            </th>
            <th scope="col" className="screen-only">
              <span className="visually-hidden">Change</span>
            </th>
            <th scope="col">Confidence</th>
            {withSources && <th scope="col">Source</th>}
          </tr>
        </thead>
        {group.records.map((r) => (
          <tbody key={r.id}>
            <tr className="record-row">
              <th scope="rowgroup" colSpan={columns}>
                <RecordHead record={r} />
              </th>
            </tr>
            {r.rows.map((row) =>
              row.key === editing ? (
                <EditRow
                  key={row.key}
                  row={row}
                  columns={columns}
                  onDone={() => {
                    setEditing(null);
                    setFocusKey(row.key);
                  }}
                />
              ) : (
                <ValueRow key={row.key} row={row} withSources={withSources} focus={row.key === focusKey} onEdit={() => setEditing(row.key)} />
              ),
            )}
          </tbody>
        ))}
      </table>
    </section>
  );
}

function RecordHead({ record }: { record: AssumptionRecord }) {
  return (
    <div className="record-head">
      <div className="record-title">
        <span className="record-name">{record.name}</span>
        <span className="record-meta">
          {CONFIDENCE_TEXT[record.confidence]} confidence · {record.review === "reviewed" ? "reviewed" : "draft, not yet reviewed"}
          {record.generic && " · generic placeholder"}
        </span>
      </div>
      <div className="record-detail">Used by {record.usedBy.join(", ")}</div>
      {record.sources.length > 0 && (
        <div className="record-detail">
          {record.sources.length === 1 ? "Source: " : "Sources: "}
          {record.sources.map((s, i) => (
            <span key={i}>
              {i > 0 && "; "}
              <SourceText source={s} />
            </span>
          ))}
        </div>
      )}
      {record.notes && <div className="record-detail">{record.notes}</div>}
    </div>
  );
}

function SourceText({ source }: { source: Source }) {
  const accessed = source.accessed ? ` (accessed ${source.accessed})` : "";
  return source.url ? (
    <>
      <a href={source.url} target="_blank" rel="noreferrer noopener">
        {source.citation}
      </a>
      {accessed}
    </>
  ) : (
    <>
      {source.citation}
      {accessed}
    </>
  );
}

function ValueRow({ row, withSources, focus, onEdit }: { row: AssumptionRow; withSources: boolean; focus: boolean; onEdit: () => void }) {
  const reset = useScenarioStore((s) => s.resetAssumption);
  const editButton = useRef<HTMLButtonElement>(null);
  // Back from changing it: the focus returns to its button.
  useEffect(() => {
    if (focus) editButton.current?.focus();
  }, [focus]);
  return (
    <tr className={row.changed ? "changed" : undefined}>
      <th scope="row" className="assumption-name">
        {row.label}
      </th>
      <td className="num assumption-value">
        <span className="value-text">
          {row.changed && <span className="changed-mark" aria-hidden="true" />}
          {withUnit(row.value, row.unit)}
          {row.changed && <span className="was"> (data: {withUnit(row.base, row.unit)})</span>}
        </span>
      </td>
      <td className="assumption-actions screen-only">
        {row.locked ? (
          <span className="fixed-note" title={row.locked}>
            Fixed<span className="visually-hidden">: {row.locked}</span>
          </span>
        ) : (
          <span className="value-actions">
            <button ref={editButton} type="button" className="link" onClick={onEdit} aria-label={`Change ${row.label}`}>
              Change
            </button>
            {row.changed && (
              <button type="button" className="link" onClick={() => {
                  reset(row.ref);
                  editButton.current?.focus();
                }}
                aria-label={`Reset ${row.label} to the data's value`}
              >
                Reset
              </button>
            )}
          </span>
        )}
      </td>
      <td>{CONFIDENCE_TEXT[row.confidence]}</td>
      {withSources && <td className="assumption-source">{row.source ? <SourceText source={row.source} /> : "As the record"}</td>}
    </tr>
  );
}

function EditRow({ row, columns, onDone }: { row: AssumptionRow; columns: number; onDone: () => void }) {
  const setAssumption = useScenarioStore((s) => s.setAssumption);
  const [text, setText] = useState(String(row.value));
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);
  const save = (e: FormEvent) => {
    e.preventDefault();
    const cleaned = text.trim().replace(/,/g, "");
    const value = cleaned === "" ? Number.NaN : Number(cleaned);
    const a = { ...row.ref, value };
    const problem = assumptionProblem(a);
    if (problem) {
      setError(problem);
      input.current?.focus();
      return;
    }
    setAssumption(a);
    onDone();
  };
  const errorId = `assumption-error-${row.key}`;
  return (
    <tr className="editing">
      <th scope="row" className="assumption-name">
        {row.label}
      </th>
      <td colSpan={columns - 1}>
        <form className="value-editor" onSubmit={save} onKeyDown={(e) => e.key === "Escape" && onDone()}>
          <input
            ref={input}
            type="text"
            inputMode="decimal"
            className="inline"
            value={text}
            aria-label={`${row.label}${row.unit ? `, ${row.unit}` : ""}`}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            onChange={(e) => {
              setText(e.target.value);
              setError(null);
            }}
          />
          {row.unit && <span className="unit">{row.unit}</span>}
          <button type="submit" className="link">
            Save
          </button>
          <button type="button" className="link" onClick={onDone}>
            Cancel
          </button>
          <span className="hint">The data's value: {withUnit(row.base, row.unit)}</span>
          {error && (
            <span id={errorId} className="error" role="alert">
              {error}
            </span>
          )}
        </form>
      </td>
    </tr>
  );
}

import { useEffect, useRef, useState } from "react";
import { useAppStore } from "../state/appStore";
import { useLibraryStore, useUnsavedChanges, type ExportedFile } from "../state/libraryStore";
import { currentGrid, useScenarioStore } from "../state/scenarioStore";
import { MAX_FILE_BYTES } from "./file";
import type { LibraryEntry } from "./storage";
import { scenarioSummary } from "./summary";

/** Something to do once the user has said what to do with the unsaved changes. */
interface Pending {
  /** "open “Raid on X”", "start a new scenario"… */
  what: string;
  run: () => Promise<unknown> | void;
}

export function LibraryPanel() {
  const refresh = useLibraryStore((s) => s.refresh);
  const dismissNotice = useLibraryStore((s) => s.dismissNotice);
  const unsaved = useUnsavedChanges();
  const [pending, setPending] = useState<Pending | null>(null);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  /** Do it now, or first ask what to do with the unsaved changes. */
  const guarded = (what: string, run: Pending["run"]) => {
    if (unsaved) {
      // The question replaces whatever the last action said.
      dismissNotice();
      setPending({ what, run });
    } else {
      setPending(null);
      void run();
    }
  };

  return (
    <>
      <h1>Scenario library</h1>
      <p>
        Scenarios are saved in this browser, on this computer, with their baked terrain. Export one to a file to keep a copy, move it to another computer or share it;
        import a file to add it to the library.
      </p>
      {/* Kept in sight at the top of the panel: what the last action did, and the question before the scenario is replaced. */}
      <div className="library-status">
        <Notice />
        {pending && <UnsavedPrompt pending={pending} onDone={() => setPending(null)} />}
      </div>
      <CurrentSection unsaved={unsaved} />
      <StartSection guarded={guarded} />
      <SavedSection guarded={guarded} unsaved={unsaved} />
    </>
  );
}

function Notice() {
  const notice = useLibraryStore((s) => s.notice);
  const dismiss = useLibraryStore((s) => s.dismissNotice);
  if (!notice) return null;
  return (
    <div className={`library-notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
      <span>{notice.text}</span>
      <button type="button" className="link" onClick={dismiss} aria-label="Dismiss">
        Dismiss
      </button>
    </div>
  );
}

/** Asked before the scenario being edited is replaced while it has unsaved changes. */
function UnsavedPrompt({ pending, onDone }: { pending: Pending; onDone: () => void }) {
  const name = useLibraryStore((s) => s.current.name);
  const save = useLibraryStore((s) => s.save);
  const busy = useLibraryStore((s) => s.busy);
  const unavailable = useLibraryStore((s) => s.status === "unavailable");
  const first = useRef<HTMLButtonElement>(null);
  // The question is asked of the user now: take the keyboard to it.
  useEffect(() => first.current?.focus(), [pending]);
  return (
    <div className="confirm" role="group" aria-label="Unsaved changes">
      <p>
        “{name}” has unsaved changes. What should happen to them before you {pending.what}?
      </p>
      <div className="row">
        <button
          ref={first}
          type="button"
          className="btn primary"
          disabled={busy || unavailable}
          onClick={async () => {
            if (!(await save())) return;
            onDone();
            await pending.run();
          }}
        >
          Save them first
        </button>
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={async () => {
            onDone();
            await pending.run();
          }}
        >
          Discard them
        </button>
        <button type="button" className="btn" onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function CurrentSection({ unsaved }: { unsaved: boolean }) {
  const current = useLibraryStore((s) => s.current);
  const entry = useLibraryStore((s) => s.entries.find((e) => e.id === s.current.id));
  const busy = useLibraryStore((s) => s.busy);
  const unavailable = useLibraryStore((s) => s.status === "unavailable");
  const setName = useLibraryStore((s) => s.setName);
  const setDescription = useLibraryStore((s) => s.setDescription);
  const save = useLibraryStore((s) => s.save);
  const saveAsNew = useLibraryStore((s) => s.saveAsNew);
  const exportCurrent = useLibraryStore((s) => s.exportCurrent);
  const hasArea = useScenarioStore((s) => s.targetArea !== null);
  const baked = useScenarioStore((s) => currentGrid(s) !== null);
  const setStage = useAppStore((s) => s.setStage);

  const state = !current.id ? "Not in the library yet." : unsaved ? "Changed since it was saved." : `Saved${entry ? ` ${formatDate(entry.savedAt)}` : ""}.`;

  return (
    <section aria-label="This scenario">
      <h2>This scenario</h2>
      <label className="field">
        <span>Name</span>
        <input type="text" className="text-input" value={current.name} maxLength={200} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>Description</span>
        <textarea className="text-input" rows={3} maxLength={10_000} value={current.description} onChange={(e) => setDescription(e.target.value)} />
      </label>
      <p className="hint">
        {state}{" "}
        {baked ? (
          "Its baked terrain is saved with it, so every run uses the same terrain."
        ) : (
          <>
            {hasArea ? "Its theater is not baked: " : "No target area is drawn yet: "}
            <button type="button" className="link" onClick={() => setStage("editor")}>
              {hasArea ? "bake it in the Editor" : "draw one in the Editor"}
            </button>{" "}
            to save the terrain with it.
          </>
        )}
      </p>
      <div className="row">
        <button type="button" className="btn primary" disabled={busy || unavailable || (Boolean(current.id) && !unsaved)} onClick={() => void save()}>
          {current.id ? "Save" : "Save to the library"}
        </button>
        {current.id && (
          <button type="button" className="btn" disabled={busy || unavailable} onClick={() => void saveAsNew()}>
            Save as a copy
          </button>
        )}
        <button type="button" className="btn" onClick={() => download(exportCurrent())}>
          Export to a file
        </button>
      </div>
    </section>
  );
}

function StartSection({ guarded }: { guarded: (what: string, run: Pending["run"]) => void }) {
  const newScenario = useLibraryStore((s) => s.newScenario);
  const openDemo = useLibraryStore((s) => s.openDemo);
  const importFile = useLibraryStore((s) => s.importFile);
  const busy = useLibraryStore((s) => s.busy);
  const unavailable = useLibraryStore((s) => s.status === "unavailable");
  const input = useRef<HTMLInputElement>(null);
  const setStage = useAppStore((s) => s.setStage);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_FILE_BYTES) {
      useLibraryStore.setState({ notice: { kind: "error", text: "This file is too large to be a WhatIfSim scenario." } });
      return;
    }
    await importFile(await file.text());
  };

  return (
    <section aria-label="Start another scenario">
      <h2>Start another</h2>
      <div className="row">
        <button
          type="button"
          className="btn"
          onClick={() =>
            guarded("start a new scenario", () => {
              newScenario();
              setStage("editor");
            })
          }
        >
          New empty scenario
        </button>
        <button
          type="button"
          className="btn"
          onClick={() =>
            guarded("open the demo", () => {
              openDemo();
              setStage("editor");
            })
          }
        >
          Open the demo
        </button>
        <button type="button" className="btn" disabled={busy || unavailable} onClick={() => input.current?.click()}>
          Import a file…
        </button>
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            void pick(file);
          }}
        />
      </div>
    </section>
  );
}

function SavedSection({ guarded, unsaved }: { guarded: (what: string, run: Pending["run"]) => void; unsaved: boolean }) {
  const status = useLibraryStore((s) => s.status);
  const entries = useLibraryStore((s) => s.entries);

  return (
    <section aria-label="Saved scenarios">
      <h2>Saved scenarios{status === "ready" && entries.length > 0 ? ` (${entries.length})` : ""}</h2>
      {status === "loading" && <p className="hint">Reading the library…</p>}
      {status === "unavailable" && <p className="hint">Saving is not possible in this browser; scenarios can still be exported to files.</p>}
      {status === "ready" && entries.length === 0 && <p className="hint">Nothing saved yet. Save this scenario, or import a file.</p>}
      {entries.length > 0 && (
        <ul className="library-list">
          {entries.map((e) => (
            <EntryRow key={e.id} entry={e} guarded={guarded} unsaved={unsaved} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** A saved scenario. `unsaved`: the scenario being edited has unsaved changes. */
function EntryRow({ entry, guarded, unsaved }: { entry: LibraryEntry; guarded: (what: string, run: Pending["run"]) => void; unsaved: boolean }) {
  const open = useLibraryStore((s) => s.open);
  const duplicate = useLibraryStore((s) => s.duplicate);
  const remove = useLibraryStore((s) => s.remove);
  const exportEntry = useLibraryStore((s) => s.exportEntry);
  const busy = useLibraryStore((s) => s.busy);
  const isCurrent = useLibraryStore((s) => s.current.id === entry.id);
  const highlighted = useLibraryStore((s) => s.highlight === entry.id);
  const setStage = useAppStore((s) => s.setStage);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const summary = scenarioSummary(entry.scenario);

  return (
    <li className={`library-entry${highlighted ? " highlighted" : ""}`} aria-current={isCurrent ? "true" : undefined}>
      <div className="entry-head">
        <strong>{entry.name}</strong>
        {isCurrent && <span className="badge">Open</span>}
      </div>
      <div className="entry-meta">{summary.sides}</div>
      <div className="entry-meta">{summary.contents}</div>
      <div className="entry-meta">
        {summary.area} · {entry.hasGrid ? "terrain baked" : "terrain not baked"} · saved {formatDate(entry.savedAt)}
      </div>
      {entry.description && <p className="entry-description">{entry.description}</p>}
      {confirmDelete ? (
        <div className="confirm">
          <p>Delete “{entry.name}” from the library? This cannot be undone{isCurrent ? "; the scenario stays open, unsaved" : ""}.</p>
          <div className="row">
            <button
              type="button"
              className="btn danger"
              disabled={busy}
              onClick={async () => {
                setConfirmDelete(false);
                await remove(entry.id);
              }}
            >
              Delete
            </button>
            <button type="button" className="btn" onClick={() => setConfirmDelete(false)}>
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="row-actions">
          {(!isCurrent || unsaved) && (
            <button
              type="button"
              className="link"
              disabled={busy}
              title={isCurrent ? "Go back to the scenario as it was last saved" : undefined}
              onClick={() =>
                guarded(isCurrent ? `go back to “${entry.name}” as it was saved` : `open “${entry.name}”`, async () => {
                  if (await open(entry.id)) setStage("editor");
                })
              }
            >
              {isCurrent ? "Revert to saved" : "Open"}
            </button>
          )}
          <button type="button" className="link" disabled={busy} onClick={() => void duplicate(entry.id)}>
            Duplicate
          </button>
          <button
            type="button"
            className="link"
            disabled={busy}
            onClick={async () => {
              const file = await exportEntry(entry.id);
              if (file) download(file);
            }}
          >
            Export
          </button>
          <button type="button" className="link" disabled={busy} onClick={() => setConfirmDelete(true)}>
            Delete
          </button>
        </div>
      )}
    </li>
  );
}

/** Hand a file to the browser to download. */
function download({ fileName, text }: ExportedFile): void {
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.append(a);
  a.click();
  a.remove();
  // Revoked later: some browsers start the download only after the click handler returns.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

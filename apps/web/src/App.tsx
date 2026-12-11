import { ENGINE_VERSION } from "@whatifsim/sim";
import { useEffect } from "react";
import { GlobeView } from "./globe/GlobeView";
import { getMapMode } from "./globe/createViewer";
import { EditorPanel } from "./editor/EditorPanel";
import { LibraryPanel } from "./library/LibraryPanel";
import { PlannerPanel } from "./planner/PlannerPanel";
import { ReportPanel } from "./report/ReportPanel";
import { ReportView } from "./report/ReportView";
import { RunPanel } from "./run/RunPanel";
import { STAGES, useAppStore } from "./state/appStore";
import { useLibraryStore, useUnsavedChanges } from "./state/libraryStore";

export function App() {
  return (
    <div className="app">
      <TopBar />
      <StagePanel />
      <Main />
      <StatusBar />
      <UnsavedGuard />
    </div>
  );
}

/** The globe; in the Report stage the report lies over it (the globe stays loaded underneath, ready for the other stages). */
function Main() {
  const stage = useAppStore((s) => s.stage);
  return (
    <main className="globe">
      <GlobeView />
      {stage === "report" && <ReportView />}
    </main>
  );
}

/** While the scenario has unsaved changes, the browser asks before the page is closed or reloaded. */
function UnsavedGuard() {
  const unsaved = useUnsavedChanges();
  useEffect(() => {
    if (!unsaved) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      // Older browsers ask only when this is set.
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);
  return null;
}

/** The scenario's name, marked when it has unsaved changes; opens the Library. */
function ScenarioName() {
  const name = useLibraryStore((s) => s.current.name);
  const unsaved = useUnsavedChanges();
  const setStage = useAppStore((s) => s.setStage);
  return (
    <button type="button" className="scenario-name" title={unsaved ? "Unsaved changes: save them in the Library" : "Open the Library"} onClick={() => setStage("library")}>
      <span className="scenario-title">{name.trim() || "Untitled scenario"}</span>
      {unsaved && <span className="unsaved">unsaved</span>}
    </button>
  );
}

function TopBar() {
  const stage = useAppStore((s) => s.stage);
  const setStage = useAppStore((s) => s.setStage);
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-name">WhatIfSim</span>
        <span className="brand-tag">military what-if simulator</span>
      </div>
      <ScenarioName />
      <nav className="stages" aria-label="Workflow">
        {STAGES.map((s) => (
          <button
            key={s.id}
            type="button"
            className="stage-tab"
            title={s.description}
            aria-current={s.id === stage ? "page" : undefined}
            onClick={() => setStage(s.id)}
          >
            {s.label}
          </button>
        ))}
      </nav>
    </header>
  );
}

function StagePanel() {
  const stage = useAppStore((s) => s.stage);
  return (
    <aside className="panel">
      {stage === "library" ? <LibraryPanel /> : stage === "editor" ? <EditorPanel /> : stage === "planner" ? <PlannerPanel /> : stage === "run" ? <RunPanel /> : <ReportPanel />}
    </aside>
  );
}

function StatusBar() {
  const cursor = useAppStore((s) => s.cursor);
  const showPlaceNames = useAppStore((s) => s.showPlaceNames);
  const setShowPlaceNames = useAppStore((s) => s.setShowPlaceNames);
  const mapMode = getMapMode();
  return (
    <footer className="statusbar">
      <span className="mono">{cursor ? `${formatLat(cursor.lat)}  ${formatLon(cursor.lon)}` : "—"}</span>
      <span title={mapMode === "ion" ? "Esri World Imagery satellite map, Cesium World Terrain" : "Esri World Imagery satellite map. No Cesium ion token: flat terrain"}>
        Map: {mapMode === "ion" ? "satellite, 3D terrain" : "satellite, flat terrain"}
      </span>
      <label className="map-names" title="Country and province borders, and the names of countries, regions and cities (Esri World Boundaries and Places)">
        <input type="checkbox" checked={showPlaceNames} onChange={(e) => setShowPlaceNames(e.target.checked)} /> Borders and names
      </label>
      <span>Engine v{ENGINE_VERSION}</span>
      <span className="disclaimer">Results are model outputs under stated assumptions, not predictions.</span>
    </footer>
  );
}

function formatLat(lat: number): string {
  return `${Math.abs(lat).toFixed(4)}° ${lat >= 0 ? "N" : "S"}`;
}

function formatLon(lon: number): string {
  return `${Math.abs(lon).toFixed(4)}° ${lon >= 0 ? "E" : "W"}`;
}

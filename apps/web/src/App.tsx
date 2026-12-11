import { ENGINE_VERSION } from "@whatifsim/sim";
import { GlobeView } from "./globe/GlobeView";
import { getMapMode } from "./globe/createViewer";
import { EditorPanel } from "./editor/EditorPanel";
import { PlannerPanel } from "./planner/PlannerPanel";
import { RunPanel } from "./run/RunPanel";
import { STAGES, useAppStore, type Stage } from "./state/appStore";

export function App() {
  return (
    <div className="app">
      <TopBar />
      <StagePanel />
      <main className="globe">
        <GlobeView />
      </main>
      <StatusBar />
    </div>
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
      <nav className="stages" aria-label="Workflow">
        {STAGES.map((s) => (
          <button key={s.id} type="button" className="stage-tab" aria-current={s.id === stage ? "page" : undefined} onClick={() => setStage(s.id)}>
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
      {stage === "editor" ? <EditorPanel /> : stage === "planner" ? <PlannerPanel /> : stage === "run" ? <RunPanel /> : <PlaceholderPanel stage={stage} />}
    </aside>
  );
}

function PlaceholderPanel({ stage }: { stage: Stage }) {
  const info = STAGES.find((s) => s.id === stage) ?? STAGES[0]!;
  return (
    <>
      <h1>{info.title}</h1>
      <p>{info.description}</p>
      <p className="badge">Coming in {info.milestone}</p>
    </>
  );
}

function StatusBar() {
  const cursor = useAppStore((s) => s.cursor);
  const showMapLabels = useAppStore((s) => s.showMapLabels);
  const setShowMapLabels = useAppStore((s) => s.setShowMapLabels);
  const mapMode = getMapMode();
  return (
    <footer className="statusbar">
      <span className="mono">{cursor ? `${formatLat(cursor.lat)}  ${formatLon(cursor.lon)}` : "—"}</span>
      <span title={mapMode === "ion" ? "Esri World Imagery satellite map, Cesium World Terrain" : "Esri World Imagery satellite map. No Cesium ion token: flat terrain"}>
        Map: {mapMode === "ion" ? "satellite, 3D terrain" : "satellite, flat terrain"}
      </span>
      <label className="check status-check" title="Country borders and the names of countries and cities (Esri World Boundaries and Places)">
        <input type="checkbox" checked={showMapLabels} onChange={(e) => setShowMapLabels(e.target.checked)} /> Borders and names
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

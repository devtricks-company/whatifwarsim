import { bboxSizeKm, type BakeProgress, type BBox } from "@whatifsim/geo";
import { currentGrid, useScenarioStore } from "../state/scenarioStore";
import { bakeClient } from "./bakeClient";
import { formatKm, MARGIN_KM } from "./targetArea";
import { cssColor, TERRAIN_LEGEND } from "./terrainColors";

export function EditorPanel() {
  return (
    <>
      <h1>Scenario editor</h1>
      <p>Draw the target area: where the operation happens. The theater around it is the wider area the simulation covers (bases, approach routes, air defence).</p>
      <TargetAreaSection />
      <TheaterSection />
      <TerrainSection />
      <p className="badge">Sides, forces and objectives: milestone 4</p>
    </>
  );
}

function TargetAreaSection() {
  const targetArea = useScenarioStore((s) => s.targetArea);
  const draftArea = useScenarioStore((s) => s.draftArea);
  const drawing = useScenarioStore((s) => s.drawing);
  const drawError = useScenarioStore((s) => s.drawError);
  const startDrawing = useScenarioStore((s) => s.startDrawing);
  const cancelDrawing = useScenarioStore((s) => s.cancelDrawing);
  const shown = draftArea ?? targetArea;

  return (
    <section aria-label="Target area">
      <h2>Target area</h2>
      <button type="button" className={drawing ? "btn" : "btn primary"} onClick={drawing ? cancelDrawing : startDrawing}>
        {drawing ? "Cancel drawing" : targetArea ? "Redraw target area" : "Draw target area"}
      </button>
      {drawing && <p className="hint">Drag on the globe to draw a box. Esc cancels. The camera is locked while drawing.</p>}
      {drawError && (
        <p className="error" role="alert">
          {drawError}
        </p>
      )}
      {shown && <BoxFacts bbox={shown} />}
    </section>
  );
}

function TheaterSection() {
  const marginKm = useScenarioStore((s) => s.marginKm);
  const setMarginKm = useScenarioStore((s) => s.setMarginKm);
  const theater = useScenarioStore((s) => s.theater);
  const hasTarget = useScenarioStore((s) => s.targetArea !== null);

  return (
    <section aria-label="Theater">
      <h2>Theater</h2>
      <label className="field">
        <span>
          Margin around the target area: <strong>{marginKm} km</strong>
        </span>
        <input
          type="range"
          min={MARGIN_KM.min}
          max={MARGIN_KM.max}
          step={MARGIN_KM.step}
          value={marginKm}
          onChange={(e) => setMarginKm(Number(e.target.value))}
        />
      </label>
      {!hasTarget && <p className="hint">Draw a target area first.</p>}
      {theater && (
        <>
          <dl className="facts">
            <dt>Size</dt>
            <dd>
              {formatKm(theater.widthKm)} × {formatKm(theater.heightKm)} km
            </dd>
            <dt>Grid</dt>
            <dd>
              {theater.plan.cols} × {theater.plan.rows} cells of {formatMetres(theater.plan.cellSizeM)}
            </dd>
          </dl>
          {theater.error && (
            <p className="error" role="alert">
              {theater.error}
            </p>
          )}
        </>
      )}
    </section>
  );
}

function TerrainSection() {
  const theater = useScenarioStore((s) => s.theater);
  const bake = useScenarioStore((s) => s.bake);
  const grid = useScenarioStore((s) => s.grid);
  const fresh = useScenarioStore(currentGrid);
  const summary = useScenarioStore((s) => s.gridSummary);
  const showGrid = useScenarioStore((s) => s.showGrid);
  const setShowGrid = useScenarioStore((s) => s.setShowGrid);
  const baking = bake.status === "baking";
  const canBake = Boolean(theater && !theater.error) && !baking;

  return (
    <section aria-label="Terrain">
      <h2>Terrain</h2>
      <p className="hint">
        Baking loads real elevation, water, land cover and roads for the theater into the simulation grid. It is stored with the scenario so every run uses the same
        terrain.
      </p>
      <div className="row">
        <button
          type="button"
          className="btn primary"
          disabled={!canBake}
          onClick={() => theater && bakeClient.bake(theater.theater, theater.plan)}
        >
          {fresh ? "Bake again" : "Bake theater"}
        </button>
        {baking && (
          <button type="button" className="btn" onClick={bakeClient.cancel}>
            Cancel
          </button>
        )}
      </div>
      {baking && <BakeProgressBar progress={bake.progress} />}
      {bake.status === "error" && (
        <p className="error" role="alert">
          {bake.message}
        </p>
      )}
      {grid && !fresh && !baking && <p className="warning">The theater changed after the last bake. Bake again to update the terrain.</p>}
      {fresh && summary && (
        <>
          <dl className="facts">
            <dt>Water</dt>
            <dd>{pct(summary.share.Water)}</dd>
            <dt>Urban</dt>
            <dd>{pct(summary.share.Urban)}</dd>
            <dt>Forest</dt>
            <dd>{pct(summary.share.Forest)}</dd>
            <dt>Wetland</dt>
            <dd>{pct(summary.share.Wetland)}</dd>
            <dt>Rough</dt>
            <dd>{pct(summary.share.Rough)}</dd>
            <dt>Road cells</dt>
            <dd>
              {summary.roadCells.toLocaleString("en-US")} ({pct(summary.roadCells / summary.cells)})
            </dd>
            <dt>Land elevation</dt>
            <dd>{summary.landElevation ? `${summary.landElevation.min.toLocaleString("en-US")} to ${summary.landElevation.max.toLocaleString("en-US")} m` : "—"}</dd>
          </dl>
          <label className="check">
            <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} /> Show terrain grid on the globe
          </label>
          {showGrid && (
            <ul className="legend" aria-label="Terrain grid legend">
              {TERRAIN_LEGEND.map((item) => (
                <li key={item.label}>
                  <span className="swatch" style={{ background: cssColor(item.color) }} />
                  {item.label}
                </li>
              ))}
            </ul>
          )}
          <p className="attribution">Data: {fresh.attribution.join(" · ")}</p>
        </>
      )}
    </section>
  );
}

function BakeProgressBar({ progress }: { progress: BakeProgress | null }) {
  return (
    <div className="bake-progress">
      <progress value={progress?.done ?? 0} max={progress?.total || 1} />
      <span className="hint">{progress ? `Loading map tiles: ${progress.done} of ${progress.total} (${progress.phase})` : "Preparing…"}</span>
    </div>
  );
}

function pct(share: number): string {
  if (share === 0) return "0%";
  return share < 0.001 ? "<0.1%" : `${(share * 100).toFixed(1)}%`;
}

function BoxFacts({ bbox }: { bbox: BBox }) {
  const { widthKm, heightKm } = bboxSizeKm(bbox);
  return (
    <dl className="facts">
      <dt>Size</dt>
      <dd>
        {formatKm(widthKm)} × {formatKm(heightKm)} km
      </dd>
      <dt>Bounds</dt>
      <dd className="mono">
        {bbox.south.toFixed(3)}…{bbox.north.toFixed(3)}° lat
        <br />
        {bbox.west.toFixed(3)}…{bbox.east.toFixed(3)}° lon
      </dd>
    </dl>
  );
}

function formatMetres(m: number): string {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`;
}

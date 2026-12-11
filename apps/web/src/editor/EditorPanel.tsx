import type { CountryInventory, Source } from "@whatifsim/data";
import { bboxSizeKm, type BakeProgress, type BBox } from "@whatifsim/geo";
import { SIDES, type SideId } from "@whatifsim/sim";
import { useMemo, useState } from "react";
import { CONFIDENCE_TEXT } from "../assumptions/useAssumptions";
import { formatHOffset } from "../run/format";
import { AI_DOCTRINES, doctrineFor, UNIT_TEMPLATES } from "../run/simRules";
import { COUNTRIES_WITH_DATA, COUNTRIES_WITHOUT_DATA, countryName, SAMPLE_COUNTRIES, SIDE_ROLE, sideLabel } from "../scenario/countries";
import { flightsAt, findUnit, templateLabel, unitKind, type UnitKind } from "../scenario/forces";
import { canField, inventoryLines, inventoryOf, moreAvailable, ownedPlatforms, platformsInUse } from "../scenario/inventory";
import { objectivesNeeded, OBJECTIVE_RADII_KM } from "../scenario/objectives";
import { ordersText } from "../scenario/phases";
import { MIN_SEA_KM2 } from "../scenario/placement";
import { AT_H_HOUR, type Availability, type Controller, type ScenarioAirbase, type ScenarioObjective, type ScenarioUnit } from "../scenario/types";
import { currentGrid, useForceProblems, useScenarioStore, type Placing } from "../state/scenarioStore";
import { bakeClient } from "./bakeClient";
import { formatKm, MARGIN_KM } from "./targetArea";
import { cssColor, TERRAIN_LEGEND } from "./terrainColors";

export function EditorPanel() {
  return (
    <>
      <h1>Scenario editor</h1>
      <p>
        Draw the target area: where the operation happens. The theater around it is the wider area the simulation covers (bases, approach routes, air
        defence). Then choose who fights.
      </p>
      <EditingStatus />
      <TargetAreaSection />
      <TheaterSection />
      <TerrainSection />
      <SidesSection />
      <ForcesSection />
      <ObjectivesSection />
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

const CONTROLLERS: { id: Controller; label: string; title: string }[] = [
  { id: "player", label: "You", title: "You give this side's orders" },
  { id: "computer", label: "The computer", title: "The computer gives this side's orders from H-hour" },
];

function SidesSection() {
  return (
    <section aria-label="Sides">
      <h2>Sides</h2>
      {SIDES.map((side) => (
        <SideFields key={side} side={side} />
      ))}
      <p className="hint">
        The computer plays a side by its doctrine: on the attack it goes for the objectives its side does not hold, in defence it holds its ground. It
        gives orders only to units that have none left, so the opening orders and the Planner&apos;s phases still apply. Either side can be handed over or
        taken back during a run. The doctrines are generic, not any country&apos;s.
      </p>
    </section>
  );
}

function SideFields({ side }: { side: SideId }) {
  const setup = useScenarioStore((s) => s.sides[side]);
  const setSideCountry = useScenarioStore((s) => s.setSideCountry);
  const setSideController = useScenarioStore((s) => s.setSideController);
  const setSideDoctrine = useScenarioStore((s) => s.setSideDoctrine);
  const role = SIDE_ROLE[side];
  const doctrine = doctrineFor(side, setup.doctrine);
  // The posture that suits the side first.
  const groups = (side === "attacker" ? (["attack", "defence"] as const) : (["defence", "attack"] as const)).map((posture) => ({
    posture,
    label: posture === "attack" ? "Attack: take the objectives" : "Defence: hold the ground",
    doctrines: AI_DOCTRINES.filter((d) => d.posture === posture),
  }));
  return (
    <div className="side-fields">
      <label className="field">
        <span>{role}</span>
        <select value={setup.country ?? ""} onChange={(e) => setSideCountry(side, e.target.value || null)}>
          <option value="">No country</option>
          <optgroup label="Countries with equipment data (public sources)">
            {COUNTRIES_WITH_DATA.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Sample countries (made-up inventories)">
            {SAMPLE_COUNTRIES.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="Other countries (no equipment data yet)">
            {COUNTRIES_WITHOUT_DATA.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </optgroup>
        </select>
      </label>
      <div className="choices two" role="group" aria-label={`Who gives the ${role.toLowerCase()}'s orders`}>
        {CONTROLLERS.map((c) => (
          <button key={c.id} type="button" className="choice" aria-pressed={setup.controller === c.id} title={c.title} onClick={() => setSideController(side, c.id)}>
            {c.label}
          </button>
        ))}
      </div>
      <label className="field">
        <span>{setup.controller === "computer" ? "Doctrine" : "Doctrine, if handed to the computer"}</span>
        <select value={doctrine.id} onChange={(e) => setSideDoctrine(side, e.target.value)}>
          {groups.map((g) => (
            <optgroup key={g.posture} label={g.label}>
              {g.doctrines.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <p className="hint">{doctrine.summary}</p>
    </div>
  );
}

function ForcesSection() {
  const forcesFrom = useScenarioStore((s) => s.forcesFrom);
  const hasUnits = useScenarioStore((s) => s.units.length > 0);
  const onTerrain = useScenarioStore((s) => currentGrid(s) !== null);
  const { resetToDemoForces, clearForces } = useScenarioStore.getState();
  const problems = useForceProblems();
  return (
    <section aria-label="Forces">
      <h2>Forces</h2>
      <p className="hint">
        {forcesFrom === "demo"
          ? `The demo forces, airbases and objectives: they are placed again whenever the target area or the terrain changes, with ships when the baked theater has a sea of at least ${MIN_SEA_KM2} km². `
          : ""}
        Add units from each side&apos;s inventory, then click inside its deploy zone (its shaded box on the globe) to place them. Flights are based at an
        airbase: add the side&apos;s airbases first, then click one to base a flight there. A land unit clicked onto a friendly landing ship or transport
        helicopter flight starts aboard. Each unit is in place and ready at H-hour unless you set it to be ready, or to arrive, later.
        {onTerrain ? "" : " Until the terrain is baked, the editor cannot tell land from sea: bake it to keep land units on land and ships on the water."}
      </p>
      <div className="row">
        <button type="button" className="btn" disabled={forcesFrom === "demo"} onClick={resetToDemoForces}>
          Use the demo forces
        </button>
        <button type="button" className="btn" disabled={!hasUnits} onClick={clearForces}>
          Remove all units
        </button>
      </div>
      {problems.length > 0 && (
        <div role="alert">
          <p className="error">Fix these before a run can start:</p>
          <ul className="problems">
            {problems.map((p, i) => (
              <li key={i}>{p.message}</li>
            ))}
          </ul>
        </div>
      )}
      {SIDES.map((side) => (
        <SideForces key={side} side={side} />
      ))}
    </section>
  );
}

/**
 * What the globe is waiting for, and why the last placement was refused. It
 * stays in view at the top of the panel while it scrolls: the Move buttons
 * can be far down.
 */
function EditingStatus() {
  const forcesNotice = useScenarioStore((s) => s.forcesNotice);
  return (
    <div className="forces-status">
      <PlacingHint />
      {forcesNotice && (
        <p className="warning" role="status">
          {forcesNotice}
        </p>
      )}
    </div>
  );
}

/** What the globe is waiting for while a unit, airbase or objective is being placed. */
function PlacingHint() {
  const placing = useScenarioStore((s) => s.placing);
  const units = useScenarioStore((s) => s.units);
  const airbases = useScenarioStore((s) => s.airbases);
  const objectives = useScenarioStore((s) => s.objectives);
  const text = placing ? placingText(placing, units, airbases, objectives) : null;
  if (!text) return null;
  return (
    <div className="placing" role="status">
      <p>{text} Esc cancels.</p>
      <button type="button" className="btn" onClick={useScenarioStore.getState().cancelPlacing}>
        Cancel
      </button>
    </div>
  );
}

function placingText(
  placing: Placing,
  units: readonly ScenarioUnit[],
  airbases: readonly ScenarioAirbase[],
  objectives: readonly ScenarioObjective[] = [],
): string | null {
  if (placing.kind === "newObjective") return "Click on land inside the theater to place a new objective.";
  if (placing.kind === "moveObjective") {
    const o = objectives.find((x) => x.id === placing.objective);
    return o ? `Click on land inside the theater to move ${o.name}.` : null;
  }
  if (placing.kind === "newAirbase") return `Click on land inside the ${SIDE_ROLE[placing.side].toLowerCase()}'s deploy zone to place a new airbase.`;
  if (placing.kind === "moveAirbase") {
    const base = airbases.find((b) => b.id === placing.airbase);
    if (!base) return null;
    const flights = flightsAt(units, base.id).length;
    return `Click on land inside the ${SIDE_ROLE[base.side].toLowerCase()}'s deploy zone to move ${base.name}${flights > 0 ? ` (its ${plural(flights, "flight")} go with it)` : ""}.`;
  }
  const moving = placing.kind === "move" ? findUnit(units, placing.unit) : undefined;
  const side = placing.kind === "new" ? placing.side : moving?.side;
  if (!side) return null;
  const template = placing.kind === "new" ? placing.template : moving!.unit.template;
  const what = placing.kind === "new" ? `a new ${templateLabel(placing.template)}` : moving!.unit.name;
  const role = SIDE_ROLE[side].toLowerCase();
  if (unitKind(template) === "flight") return `Click one of the ${role}'s airbases to base ${what} there.`;
  return `Click inside the ${role}'s deploy zone to place ${what}.`;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** The areas the attacker has to take, and how a run is decided. */
function ObjectivesSection() {
  const objectives = useScenarioStore((s) => s.objectives);
  const { startPlacing } = useScenarioStore.getState();
  return (
    <section aria-label="Objectives">
      <h2>Objectives</h2>
      <p className="hint">
        Areas the attacker has to take from the defender, who holds them at H-hour. A side takes one when its land units are inside it and the enemy&apos;s
        are not; with both inside it stays with its holder. Flights, ships and broken units take nothing.
      </p>
      <ul className="force-list">
        {objectives.map((o) => (
          <ObjectiveRow key={o.id} objective={o} />
        ))}
      </ul>
      <button type="button" className="btn" onClick={() => startPlacing({ kind: "newObjective" })}>
        Add an objective
      </button>
      {objectives.length === 0 ? (
        <p className="hint">Without objectives a run is never decided: it goes on until you stop it.</p>
      ) : (
        <VictoryRulesEditor count={objectives.length} />
      )}
    </section>
  );
}

function ObjectiveRow({ objective }: { objective: ScenarioObjective }) {
  const moving = useScenarioStore((s) => s.placing?.kind === "moveObjective" && s.placing.objective === objective.id);
  const { startPlacing, removeObjective, setObjectiveRadius } = useScenarioStore.getState();
  return (
    <li>
      <div className="force-row">
        <span>
          {objective.name}
          <span className="template">
            <select
              className="inline"
              aria-label={`Size of ${objective.name}`}
              value={objective.radiusKm}
              onChange={(e) => setObjectiveRadius(objective.id, Number(e.target.value))}
            >
              {OBJECTIVE_RADII_KM.map((r) => (
                <option key={r} value={r}>
                  {r * 2} km across
                </option>
              ))}
            </select>
          </span>
        </span>
        <span className="row-actions">
          <button type="button" className="link" aria-pressed={moving} onClick={() => startPlacing({ kind: "moveObjective", objective: objective.id })}>
            Move
          </button>
          <button type="button" className="link" onClick={() => removeObjective(objective.id)}>
            Remove
          </button>
        </span>
      </div>
    </li>
  );
}

/** Longest time limit that can be set, hours: two weeks. */
const MAX_LIMIT_HOURS = 336;

/** How a run is decided: how many objectives the attacker has to hold, for how long, and by when. */
function VictoryRulesEditor({ count }: { count: number }) {
  const victory = useScenarioStore((s) => s.victory);
  const { setVictory } = useScenarioStore.getState();
  const needed = objectivesNeeded(victory, count);
  const whole = (v: number, min: number, max: number) => (Number.isFinite(v) ? Math.min(max, Math.max(min, Math.round(v))) : null);
  return (
    <div className="victory-rules">
      <h3>Victory</h3>
      <p>
        The attacker wins by holding{" "}
        <select
          className="inline"
          aria-label="Objectives the attacker has to hold"
          value={String(victory.needed)}
          onChange={(e) => setVictory({ needed: e.target.value === "all" ? "all" : Number(e.target.value) })}
        >
          <option value="all">{count === 1 ? "the objective" : `all ${count} objectives`}</option>
          {count > 1 &&
            Array.from({ length: count - 1 }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n} of the {count} objectives
              </option>
            ))}
          {victory.needed !== "all" && victory.needed >= count && (
            <option value={victory.needed} disabled>
              {victory.needed} objectives (there are only {count})
            </option>
          )}
        </select>{" "}
        for{" "}
        <input
          type="number"
          className="inline"
          min={0}
          max={1440}
          step={5}
          value={Math.round(victory.holdFor / 60)}
          aria-label="Minutes the attacker has to hold them"
          onChange={(e) => {
            const m = whole(e.target.valueAsNumber, 0, 1440);
            if (m !== null) setVictory({ holdFor: m * 60 });
          }}
        />{" "}
        min without a break. Otherwise the defender wins at H+
        <input
          type="number"
          className="inline"
          min={1}
          max={MAX_LIMIT_HOURS}
          value={Math.round(victory.timeLimit / 3600)}
          aria-label="Hours after H-hour when the defender wins"
          onChange={(e) => {
            const h = whole(e.target.valueAsNumber, 1, MAX_LIMIT_HOURS);
            if (h !== null) setVictory({ timeLimit: h * 3600 });
          }}
        />{" "}
        h.
      </p>
      <p className="hint">
        {needed > count
          ? "Choose how many objectives the attacker has to hold."
          : `The run pauses when it is decided; you can play on, but the outcome stands.`}
      </p>
    </div>
  );
}

const KIND_GROUPS: { label: string; kinds: UnitKind[] }[] = [
  { label: "Land", kinds: ["land", "installation"] },
  { label: "Air", kinds: ["flight"] },
  { label: "Sea", kinds: ["ship"] },
];

/** One side's forces: how they are limited, adding units, its deploy zone, its inventory and its units. */
function SideForces({ side }: { side: SideId }) {
  const setup = useScenarioStore((s) => s.sides[side]);
  const allUnits = useScenarioStore((s) => s.units);
  const allAirbases = useScenarioStore((s) => s.airbases);
  const airbases = allAirbases.filter((b) => b.side === side);
  const drawingZone = useScenarioStore((s) => s.drawingZone === side);
  const onTerrain = useScenarioStore((s) => currentGrid(s) !== null);
  const { startPlacing, startZoneDrawing, cancelZoneDrawing } = useScenarioStore.getState();
  const units = allUnits.filter((u) => u.side === side);
  const aboard = units.reduce((n, u) => n + u.aboard.length, 0);
  const owned = useMemo(() => ownedPlatforms(setup.country), [setup.country]);
  const used = useMemo(() => platformsInUse(allUnits, side), [allUnits, side]);
  const inventory = inventoryOf(setup.country);
  const country = setup.country ? countryName(setup.country) : null;

  return (
    <div className="side-forces">
      <h3>
        {sideLabel(side, setup)}: {units.length} units{aboard > 0 ? `, ${aboard} more aboard` : ""}
      </h3>
      <p className="hint">
        {inventory
          ? inventory.generic
            ? `Limited to what ${country} owns (made-up sample data, as of ${inventory.asOf}).`
            : `Limited to what ${country} owns, as of ${inventory.asOf}: counts from public sources, many of them estimates (see the inventory below).`
          : country
            ? `There is no inventory data for ${country} yet, so its forces are not limited.`
            : "No country, so the forces are not limited."}
      </p>
      <div className="row">
        <select
          className="add-unit"
          aria-label={`Add a unit to the ${SIDE_ROLE[side].toLowerCase()}`}
          value=""
          onChange={(e) => e.target.value && startPlacing({ kind: "new", side, template: e.target.value })}
        >
          <option value="">Add a unit…</option>
          {KIND_GROUPS.map((group) => ({ group, templates: UNIT_TEMPLATES.filter((t) => group.kinds.includes(unitKind(t.id)) && canField(t.id, owned)) }))
            .filter(({ templates }) => templates.length > 0)
            .map(({ group, templates }) => (
              <optgroup key={group.label} label={group.label}>
                {templates.map((t) => {
                  const more = moreAvailable(t.id, owned, used);
                  const needsSea = unitKind(t.id) === "ship" && !onTerrain;
                  const needsBase = unitKind(t.id) === "flight" && airbases.length === 0;
                  const note = needsSea
                    ? " (bake the terrain first)"
                    : needsBase
                      ? " (add an airbase first)"
                      : more === Number.POSITIVE_INFINITY
                        ? ""
                        : more === 0
                          ? " (none left)"
                          : ` (${more} more)`;
                  return (
                    <option key={t.id} value={t.id} disabled={more < 1 || needsSea || needsBase}>
                      {templateLabel(t.id)}
                      {note}
                    </option>
                  );
                })}
              </optgroup>
            ))}
        </select>
        <button
          type="button"
          className="btn"
          onClick={drawingZone ? cancelZoneDrawing : () => startZoneDrawing(side)}
          title="Drag a box on the globe: this side's units may only be placed inside it"
        >
          {drawingZone ? "Cancel" : "Redraw deploy zone"}
        </button>
      </div>
      {drawingZone && <p className="hint">Drag a box on the globe for the {SIDE_ROLE[side].toLowerCase()}&apos;s deploy zone. Esc cancels.</p>}
      {owned && inventory && <InventoryTable inventory={inventory} owned={owned} used={used} />}
      <h4>Airbases</h4>
      {airbases.length === 0 && <p className="hint">None yet: its flights need one.</p>}
      <ul className="force-list">
        {airbases.map((b) => (
          <AirbaseRow key={b.id} airbase={b} flights={flightsAt(allUnits, b.id).length} />
        ))}
      </ul>
      <button type="button" className="btn" onClick={() => startPlacing({ kind: "newAirbase", side })}>
        Add an airbase
      </button>
      <h4>Units</h4>
      <ul className="force-list">
        {units.map((u) => (
          <ForceRow key={u.id} unit={u} />
        ))}
      </ul>
    </div>
  );
}

/** An airbase: move it (its flights go with it) or remove it (with them). */
function AirbaseRow({ airbase, flights }: { airbase: ScenarioAirbase; flights: number }) {
  const moving = useScenarioStore((s) => s.placing?.kind === "moveAirbase" && s.placing.airbase === airbase.id);
  const { startPlacing, removeAirbase } = useScenarioStore.getState();
  return (
    <li>
      <div className="force-row">
        <span>
          {airbase.name}
          <span className="template">{flights === 0 ? "no flights based here" : `${plural(flights, "flight")} based here`}</span>
        </span>
        <span className="row-actions">
          <button type="button" className="link" aria-pressed={moving} onClick={() => startPlacing({ kind: "moveAirbase", airbase: airbase.id })}>
            Move
          </button>
          <button type="button" className="link" onClick={() => removeAirbase(airbase.id)} title={flights > 0 ? `Its ${plural(flights, "flight")} ${flights === 1 ? "is" : "are"} removed too` : undefined}>
            {flights > 0 ? `Remove with its ${plural(flights, "flight")}` : "Remove"}
          </button>
        </span>
      </div>
    </li>
  );
}

/**
 * A side's inventory against its forces: what it uses of each platform, of how many it owns. Real countries' counts
 * show their confidence and sources; support not counted reads "any number".
 */
function InventoryTable({
  inventory,
  owned,
  used,
}: {
  inventory: CountryInventory;
  owned: ReadonlyMap<string, number>;
  used: ReadonlyMap<string, number>;
}) {
  const lines = inventoryLines(owned, used);
  const counts = new Map(inventory.entries.map((e) => [e.platformId, e.count]));
  const real = inventory.generic !== true;
  const sources = real ? inventorySources(inventory) : [];
  return (
    <details className="inventory">
      <summary>Inventory: in use and owned</summary>
      <table>
        <tbody>
          {lines.map((l) => {
            const count = counts.get(l.platformId);
            return (
              <tr key={l.platformId} className={l.used > l.owned ? "over" : undefined}>
                <td>{platformLabel(l.name)}</td>
                <td className="num">{l.used}</td>
                <td className="num">{l.owned === Number.POSITIVE_INFINITY ? "of any number" : `of ${l.owned.toLocaleString("en")}`}</td>
                {real && <td className="confidence">{count ? CONFIDENCE_TEXT[count.confidence] : ""}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      {real && (
        <>
          <p className="hint">
            Counts as of {inventory.asOf}, with how sure each one is. &ldquo;Any number&rdquo; marks support that public counts leave out.
            {inventory.notes ? ` ${inventory.notes}` : ""}
          </p>
          <ol className="inventory-sources">
            {sources.map((src) => (
              <li key={src.citation}>
                {src.url ? (
                  <a href={src.url} target="_blank" rel="noreferrer">
                    {src.citation}
                  </a>
                ) : (
                  src.citation
                )}
                {src.accessed ? `, accessed ${src.accessed}` : ""}
              </li>
            ))}
          </ol>
        </>
      )}
    </details>
  );
}

/** Every source an inventory cites, its own and its counts', each once. */
function inventorySources(inventory: CountryInventory): Source[] {
  const seen = new Map<string, Source>();
  for (const src of [...inventory.sources, ...inventory.entries.flatMap((e) => (e.count.source ? [e.count.source] : []))]) {
    if (!seen.has(src.citation)) seen.set(src.citation, src);
  }
  return [...seen.values()];
}

/** A unit of the forces, with the units aboard it: move or remove any of them, and set when the unit joins the fight. */
function ForceRow({ unit }: { unit: ScenarioUnit }) {
  const moving = useScenarioStore((s) => (s.placing?.kind === "move" ? s.placing.unit : null));
  const { startPlacing, removeUnit } = useScenarioStore.getState();
  const [timing, setTiming] = useState(false);
  const actions = (id: string, moveLabel: string, when = false) => (
    <span className="row-actions">
      {when && (
        <button type="button" className="link" aria-expanded={timing} onClick={() => setTiming(!timing)}>
          When
        </button>
      )}
      <button type="button" className="link" aria-pressed={moving === id} onClick={() => startPlacing({ kind: "move", unit: id })}>
        {moveLabel}
      </button>
      <button type="button" className="link" onClick={() => removeUnit(id)}>
        Remove
      </button>
    </span>
  );
  return (
    <li>
      <div className="force-row">
        <span>
          {unit.name}
          <span className="template">
            {templateLabel(unit.template)}
            {unit.available.kind !== "hHour" && ` · ${availabilityText(unit.available)}`}
            {unit.orders.length > 0 && ` · ${unit.available.kind === "hHour" ? "at H-hour" : "then"}: ${ordersText(unit.orders)}`}
          </span>
        </span>
        {actions(unit.id, "Move", true)}
      </div>
      {timing && <TimingEditor unit={unit} />}
      {unit.aboard.map((a) => (
        <div key={a.id} className="force-row aboard">
          <span>
            Aboard: {a.name}
            <span className="template">{templateLabel(a.template)}</span>
          </span>
          {actions(a.id, "Put ashore")}
        </div>
      ))}
    </li>
  );
}

function availabilityText(a: Availability): string {
  if (a.kind === "hHour") return "ready at H-hour";
  return a.kind === "ready" ? `in place, ready at ${formatHOffset(a.at)}` : `arrives at ${formatHOffset(a.at)}`;
}

/** The time a unit becomes ready or arrives by default, when first set to later: an hour after H-hour. */
const DEFAULT_LATER_S = 3600;
/** Latest time that can be set: a week after H-hour, in hours. */
const MAX_HOURS = 168;

/** When a unit joins the fight: at H-hour, in place but ready later, or arriving later; and at what time. */
function TimingEditor({ unit }: { unit: ScenarioUnit }) {
  const { setAvailability } = useScenarioStore.getState();
  const a = unit.available;
  const at = a.kind === "hHour" ? DEFAULT_LATER_S : a.at;
  const hours = Math.floor(at / 3600);
  const minutes = Math.round((at % 3600) / 60);
  const setTime = (h: number, m: number) => {
    if (a.kind === "hHour" || !Number.isFinite(h) || !Number.isFinite(m)) return;
    const clampedH = Math.min(MAX_HOURS, Math.max(0, Math.floor(h)));
    const clampedM = Math.min(59, Math.max(0, Math.floor(m)));
    setAvailability(unit.id, { kind: a.kind, at: clampedH * 3600 + clampedM * 60 });
  };
  const flight = unitKind(unit.template) === "flight";
  return (
    <div className="timing">
      <select
        aria-label={`When ${unit.name} joins the fight`}
        value={a.kind}
        onChange={(e) => {
          const kind = e.target.value as Availability["kind"];
          setAvailability(unit.id, kind === "hHour" ? AT_H_HOUR : { kind, at });
        }}
      >
        <option value="hHour">Ready at H-hour</option>
        <option value="ready">In place, ready later</option>
        <option value="arrives">Arrives later</option>
      </select>
      {a.kind !== "hHour" && (
        <span className="time">
          at H+
          <input
            type="number"
            min={0}
            max={MAX_HOURS}
            value={hours}
            aria-label="Hours after H-hour"
            onChange={(e) => setTime(e.target.valueAsNumber, minutes)}
          />
          h
          <input
            type="number"
            min={0}
            max={59}
            step={5}
            value={minutes}
            aria-label="Minutes"
            onChange={(e) => setTime(hours, e.target.valueAsNumber)}
          />
          min
        </span>
      )}
      <p className="hint">
        {a.kind === "hHour"
          ? "In place and ready to carry out its orders at H-hour."
          : a.kind === "ready"
            ? `In place at H-hour but holding${flight ? " on the ground" : ""} until then: it can be seen and hit, and fires back. Its orders start then.`
            : `Not in the theater until then. It arrives where it is placed${flight ? " (at its airbase)" : ""}${unit.aboard.length > 0 ? ", with the units aboard," : ""} and starts its orders.`}
      </p>
    </div>
  );
}

/** "Main battle tank" for "Generic main battle tank". */
function platformLabel(name: string): string {
  const short = name.replace(/^Generic /, "");
  return short.charAt(0).toUpperCase() + short.slice(1);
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

import { Cartesian2, Cartesian3, Color, DistanceDisplayCondition, HeightReference, LabelStyle, VerticalOrigin, type Entity, type Viewer } from "cesium";
import { useEffect } from "react";
import { labelMaxDistanceM, operationBBox } from "../run/operationArea";
import { flightsAt, profileOf, unitKind } from "../scenario/forces";
import type { ScenarioAirbase, ScenarioUnit } from "../scenario/types";
import { usePlannerStore } from "../state/plannerStore";
import { useScenarioStore } from "../state/scenarioStore";
import { airbaseIcon } from "./AirbaseLayer";
import { aircraftIcon, helicopterIcon, installationIcon, shipIcon, SIDE_COLORS } from "./UnitLayer";

/** Entity ids of the Editor's units start with this, followed by the ids of the units drawn there, comma-separated. */
export const FORCE_ENTITY_PREFIX = "force:";
/** Entity ids of the Editor's airbases start with this, followed by the airbase's id. */
export const AIRBASE_ENTITY_PREFIX = "editor-airbase:";

/**
 * Draws the scenario's units and airbases in the Editor, where they stand at
 * H-hour (or arrive), with the same marks as in a run: land units as dots,
 * ships as a hull, installations as squares, airbases as a runway square
 * labelled with the flights based there. A carrier's label counts the units
 * aboard. Units on the same spot share one mark, labelled with all their
 * names. The unit or airbase being moved in the Editor, or the unit selected
 * in the Planner (a flight: its airbase), is drawn larger, outlined in white.
 */
export function ForceLayer({ viewer, highlight }: { viewer: Viewer; highlight: "placing" | "planner" }) {
  useEffect(() => {
    let entities: Entity[] = [];
    const build = () => {
      for (const e of entities) viewer.entities.remove(e);
      const { units, airbases, placing } = useScenarioStore.getState();
      const plannerPick = highlight === "planner" ? usePlannerStore.getState().selected : null;
      const moving = highlight === "planner" ? plannerPick : placing?.kind === "move" ? placing.unit : null;
      const movingBase =
        highlight === "planner"
          ? (units.find((u) => u.id === plannerPick)?.airbase ?? null)
          : placing?.kind === "moveAirbase"
            ? placing.airbase
            : null;
      const points = [...units, ...airbases].map((x) => ({ position: x.position }));
      const labelCondition = points.length > 0 ? new DistanceDisplayCondition(0, labelMaxDistanceM(operationBBox(points))) : undefined;
      // Flights at one of their side's airbases are listed on its mark.
      const based = (u: ScenarioUnit) => airbases.some((b) => b.id === u.airbase && b.side === u.side);
      const spots = new Map<string, ScenarioUnit[]>();
      for (const u of units) {
        if (based(u)) continue;
        const key = `${u.side}:${u.position.lon}:${u.position.lat}`;
        spots.set(key, [...(spots.get(key) ?? []), u]);
      }
      entities = [
        ...airbases.map((b) => viewer.entities.add(airbaseEntity(b, flightsAt(units, b.id), b.id === movingBase, labelCondition))),
        ...[...spots.values()].map((group) => viewer.entities.add(spotEntity(group, group.some((u) => u.id === moving), labelCondition))),
      ];
    };
    build();
    const unsubscribe = useScenarioStore.subscribe((s, prev) => {
      if (s.units !== prev.units || s.airbases !== prev.airbases || s.placing !== prev.placing) build();
    });
    const unsubscribePlanner = usePlannerStore.subscribe((s, prev) => {
      if (highlight === "planner" && s.selected !== prev.selected) build();
    });
    return () => {
      unsubscribe();
      unsubscribePlanner();
      if (viewer.isDestroyed()) return;
      for (const e of entities) viewer.entities.remove(e);
    };
  }, [viewer, highlight]);

  return null;
}

const COMMON = { heightReference: HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY };

function labelOptions(text: string, labelCondition: DistanceDisplayCondition | undefined) {
  return {
    text,
    font: "12px system-ui, sans-serif",
    fillColor: Color.WHITE,
    outlineColor: Color.BLACK,
    outlineWidth: 3,
    style: LabelStyle.FILL_AND_OUTLINE,
    verticalOrigin: VerticalOrigin.BOTTOM,
    pixelOffset: new Cartesian2(0, -12),
    ...COMMON,
    ...(labelCondition ? { distanceDisplayCondition: labelCondition } : {}),
  };
}

/** What a unit's label says: its name, the units aboard, and when it joins if not at H-hour. */
function unitLabel(u: ScenarioUnit): string {
  const aboard = u.aboard.length > 0 ? ` (${u.aboard.length} aboard)` : "";
  const when = u.available.kind === "hHour" ? "" : u.available.kind === "ready" ? " (ready later)" : " (arrives later)";
  return `${u.name}${aboard}${when}`;
}

/** An airbase, labelled with its name and the flights based there. */
function airbaseEntity(b: ScenarioAirbase, flights: ScenarioUnit[], selected: boolean, labelCondition: DistanceDisplayCondition | undefined): Entity.ConstructorOptions {
  return {
    id: `${AIRBASE_ENTITY_PREFIX}${b.id}`,
    name: b.name,
    position: Cartesian3.fromDegrees(b.position.lon, b.position.lat),
    billboard: { image: airbaseIcon(b.side, selected), ...COMMON },
    label: labelOptions([b.name, ...flights.map((f) => `  ${unitLabel(f)}`)].join("\n"), labelCondition),
  };
}

/** One mark for the units on one spot, drawn as the first of them. */
function spotEntity(group: ScenarioUnit[], selected: boolean, labelCondition: DistanceDisplayCondition | undefined): Entity.ConstructorOptions {
  const u = group[0]!;
  const kind = unitKind(u.template);
  const icon =
    kind === "flight"
      ? (profileOf(u.template).targetClass === "rotary-wing" ? helicopterIcon : aircraftIcon)(u.side, selected, false)
      : kind === "ship"
        ? shipIcon(u.side, selected, false)
        : kind === "installation"
          ? installationIcon(u.side, selected, false)
          : null;
  return {
    id: `${FORCE_ENTITY_PREFIX}${group.map((g) => g.id).join(",")}`,
    name: group.map((g) => g.name).join(", "),
    position: Cartesian3.fromDegrees(u.position.lon, u.position.lat),
    ...(icon
      ? { billboard: { image: icon, ...COMMON } }
      : { point: { pixelSize: selected ? 16 : 12, color: SIDE_COLORS[u.side], outlineColor: selected ? Color.WHITE : Color.BLACK, outlineWidth: 2, ...COMMON } }),
    label: labelOptions(group.map(unitLabel).join("\n"), labelCondition),
  };
}

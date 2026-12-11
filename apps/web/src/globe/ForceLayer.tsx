import { Cartesian2, Cartesian3, Color, DistanceDisplayCondition, HeightReference, LabelStyle, VerticalOrigin, type Entity, type Viewer } from "cesium";
import { useEffect } from "react";
import { labelMaxDistanceM, operationBBox } from "../run/operationArea";
import { profileOf, unitKind } from "../scenario/forces";
import type { ScenarioUnit } from "../scenario/types";
import { useScenarioStore } from "../state/scenarioStore";
import { aircraftIcon, helicopterIcon, installationIcon, shipIcon, SIDE_COLORS } from "./UnitLayer";

/** Entity ids of the Editor's units start with this, followed by the ids of the units drawn there, comma-separated. */
export const FORCE_ENTITY_PREFIX = "force:";

/**
 * Draws the scenario's units in the Editor, where they stand at H-hour, with
 * the same marks as in a run: land units as dots, flights (at their base) as
 * an aircraft or helicopter, ships as a hull, installations as squares. A
 * carrier's label counts the units aboard. Units on the same spot (flights
 * at one airbase) share one mark, labelled with all their names. The unit
 * being moved is drawn larger with a white outline.
 */
export function ForceLayer({ viewer }: { viewer: Viewer }) {
  useEffect(() => {
    let entities: Entity[] = [];
    const build = () => {
      for (const e of entities) viewer.entities.remove(e);
      const { units, placing } = useScenarioStore.getState();
      const moving = placing?.kind === "move" ? placing.unit : null;
      const labelCondition = units.length > 0 ? new DistanceDisplayCondition(0, labelMaxDistanceM(operationBBox(units.map((u) => ({ position: u.position }))))) : undefined;
      const spots = new Map<string, ScenarioUnit[]>();
      for (const u of units) {
        const key = `${u.side}:${u.position.lon}:${u.position.lat}`;
        spots.set(key, [...(spots.get(key) ?? []), u]);
      }
      entities = [...spots.values()].map((group) => viewer.entities.add(spotEntity(group, group.some((u) => u.id === moving), labelCondition)));
    };
    build();
    const unsubscribe = useScenarioStore.subscribe((s, prev) => {
      if (s.units !== prev.units || s.placing !== prev.placing) build();
    });
    return () => {
      unsubscribe();
      if (viewer.isDestroyed()) return;
      for (const e of entities) viewer.entities.remove(e);
    };
  }, [viewer]);

  return null;
}

/** One mark for the units on one spot, drawn as the first of them. */
function spotEntity(group: ScenarioUnit[], selected: boolean, labelCondition: DistanceDisplayCondition | undefined): Entity.ConstructorOptions {
  const u = group[0]!;
  const kind = unitKind(u.template);
  const common = { heightReference: HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY };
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
      ? { billboard: { image: icon, ...common } }
      : { point: { pixelSize: selected ? 16 : 12, color: SIDE_COLORS[u.side], outlineColor: selected ? Color.WHITE : Color.BLACK, outlineWidth: 2, ...common } }),
    label: {
      text: group.map((g) => (g.aboard.length > 0 ? `${g.name} (${g.aboard.length} aboard)` : g.name)).join("\n"),
      font: "12px system-ui, sans-serif",
      fillColor: Color.WHITE,
      outlineColor: Color.BLACK,
      outlineWidth: 3,
      style: LabelStyle.FILL_AND_OUTLINE,
      verticalOrigin: VerticalOrigin.BOTTOM,
      pixelOffset: new Cartesian2(0, -12),
      ...common,
      ...(labelCondition ? { distanceDisplayCondition: labelCondition } : {}),
    },
  };
}

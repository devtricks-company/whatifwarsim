import {
  ArcType,
  Cartesian2,
  Cartesian3,
  Color,
  ColorMaterialProperty,
  LabelStyle,
  Math as CesiumMath,
  VerticalOrigin,
  type Entity,
  type Viewer,
} from "cesium";
import { useEffect } from "react";
import { ORDER_NAMES, plannedLegs, type PlannedLeg } from "../scenario/phases";
import { usePlannerStore } from "../state/plannerStore";
import { useScenarioStore } from "../state/scenarioStore";
import { SIDE_COLORS } from "./UnitLayer";

/** As the run's routes: a little above the ground, and drawn through hills rather than hidden by them. */
const LIFT_M = 20;
const GRANULARITY = CesiumMath.toRadians(0.01);

/**
 * Draws the open side's plan in the Planner: a straight line for each order,
 * from where the unit's earlier orders leave it to where this one takes it
 * (in a run, units follow roads and terrain). The orders of the phase being
 * planned are solid and bright, the selected unit's widest, with each end
 * labelled with the order; the other phases' are thin and faint.
 */
export function PlanLayer({ viewer }: { viewer: Viewer }) {
  useEffect(() => {
    let entities: Entity[] = [];
    const build = () => {
      for (const e of entities) viewer.entities.remove(e);
      const { units, phases } = useScenarioStore.getState();
      const { side, phase, selected } = usePlannerStore.getState();
      const legs = plannedLegs({ units, phases }).filter((l) => l.side === side);
      entities = legs.flatMap((leg, i) => legEntities(leg, i, leg.phase === phase, leg.unit === selected).map((e) => viewer.entities.add(e)));
    };
    build();
    const unsubscribe = useScenarioStore.subscribe((s, prev) => {
      if (s.units !== prev.units || s.phases !== prev.phases) build();
    });
    const unsubscribePlanner = usePlannerStore.subscribe((s, prev) => {
      if (s.side !== prev.side || s.phase !== prev.phase || s.selected !== prev.selected) build();
    });
    return () => {
      unsubscribe();
      unsubscribePlanner();
      if (viewer.isDestroyed()) return;
      for (const e of entities) viewer.entities.remove(e);
    };
  }, [viewer]);

  return null;
}

function legEntities(leg: PlannedLeg, i: number, active: boolean, selected: boolean): Entity.ConstructorOptions[] {
  const color = SIDE_COLORS[leg.side].withAlpha(active ? 0.95 : 0.45);
  const material = new ColorMaterialProperty(color);
  const line: Entity.ConstructorOptions = {
    id: `plan:${i}`,
    polyline: {
      positions: Cartesian3.fromDegreesArrayHeights([leg.from.lon, leg.from.lat, LIFT_M, leg.to.lon, leg.to.lat, LIFT_M]),
      width: selected && active ? 4 : active ? 3 : 2,
      material,
      depthFailMaterial: material,
      arcType: ArcType.GEODESIC,
      granularity: GRANULARITY,
    },
  };
  if (!active) return [line];
  return [
    line,
    {
      id: `plan-end:${i}`,
      position: Cartesian3.fromDegrees(leg.to.lon, leg.to.lat, LIFT_M),
      point: { pixelSize: selected ? 9 : 7, color, outlineColor: Color.BLACK, outlineWidth: 1, disableDepthTestDistance: Number.POSITIVE_INFINITY },
      ...(selected
        ? {
            label: {
              text: ORDER_NAMES[leg.kind],
              font: "11px system-ui, sans-serif",
              fillColor: Color.WHITE,
              outlineColor: Color.BLACK,
              outlineWidth: 3,
              style: LabelStyle.FILL_AND_OUTLINE,
              verticalOrigin: VerticalOrigin.TOP,
              pixelOffset: new Cartesian2(0, 8),
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
          }
        : {}),
    },
  ];
}

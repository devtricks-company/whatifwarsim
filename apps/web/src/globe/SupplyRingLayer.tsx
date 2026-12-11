import { ArcType, CallbackProperty, ColorMaterialProperty, Math as CesiumMath, type Viewer } from "cesium";
import { useEffect } from "react";
import { useRunStore } from "../state/runStore";
import { ringPositions } from "./SensorRingLayer";
import { SIDE_COLORS, unitIndex } from "./UnitLayer";

/**
 * A wide, translucent ring around the selected supply unit or depot, as far
 * as friendly units can be from it and still draw on its stock (wide so it
 * still shows where it lies under the thin dashed sensor ring). Shown only to
 * its own side (and the spectator).
 */
export function SupplyRingLayer({ viewer }: { viewer: Viewer }) {
  const ringKey = useRunStore((s) => {
    const unit = s.snapshot && s.selectedUnitId ? unitIndex(s.snapshot).get(s.selectedUnitId) : undefined;
    if (!unit || !unit.cargo || (s.view !== "all" && s.view !== unit.side)) return "";
    return `${unit.id}:${unit.side}`;
  });

  useEffect(() => {
    if (!ringKey) return;
    const [id, side] = ringKey.split(":") as [string, "attacker" | "defender"];
    // The run's own rules: the scenario may change the supply range.
    const rangeM = useRunStore.getState().rules.sim.supply.rangeM;
    const material = new ColorMaterialProperty(SIDE_COLORS[side].withAlpha(0.3));
    const entity = viewer.entities.add({
      id: `supply-ring:${id}`,
      polyline: {
        positions: new CallbackProperty(() => ringPositions(id, rangeM), false),
        width: 8,
        material,
        depthFailMaterial: material,
        arcType: ArcType.GEODESIC,
        granularity: CesiumMath.toRadians(0.01),
      },
    });
    return () => {
      if (!viewer.isDestroyed()) viewer.entities.remove(entity);
    };
  }, [viewer, ringKey]);

  return null;
}

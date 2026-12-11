import type { BBox } from "@whatifsim/geo";
import { SIDES, type SideId } from "@whatifsim/sim";
import { ArcType, CallbackProperty, Cartesian3, ConstantProperty, Math as CesiumMath, PolylineDashMaterialProperty, Rectangle, type Entity, type Viewer } from "cesium";
import { useEffect } from "react";
import { useScenarioStore } from "../state/scenarioStore";
import { getMapMode } from "./createViewer";
import { SIDE_COLORS } from "./UnitLayer";

/** As in TheaterLayer: plain lines a little above the smooth globe without real terrain, ground-clamped lines with it. */
const ON_TERRAIN = getMapMode() === "ion";
const LIFT_M = ON_TERRAIN ? 0 : 20;

/**
 * Draws each side's deploy zone in the Editor: a light fill in the side's
 * colour with a dashed outline. While a zone is being drawn, its box follows
 * the drag.
 */
export function ZoneLayer({ viewer }: { viewer: Viewer }) {
  useEffect(() => {
    const ground = ON_TERRAIN
      ? ({ clampToGround: true, arcType: ArcType.RHUMB } as const)
      : ({ clampToGround: false, arcType: ArcType.RHUMB, granularity: CesiumMath.toRadians(0.05) } as const);
    const entities = new Map<SideId, { fill: Entity; line: Entity }>();
    for (const side of SIDES) {
      const color = SIDE_COLORS[side];
      entities.set(side, {
        fill: viewer.entities.add({ id: `zone-fill:${side}`, rectangle: { coordinates: Rectangle.fromDegrees(0, 0, 1, 1), material: color.withAlpha(0.08) } }),
        line: viewer.entities.add({
          id: `zone-outline:${side}`,
          polyline: { ...ground, positions: [], width: 2, material: new PolylineDashMaterialProperty({ color, dashLength: 12 }) },
        }),
      });
    }

    /** The box to draw for a side: the one being dragged, if any, else its zone. */
    const boxOf = (side: SideId): BBox => {
      const s = useScenarioStore.getState();
      return s.drawingZone === side && s.draftZone ? s.draftZone : s.zones[side];
    };
    let dynamic: SideId | null = null;
    const apply = () => {
      const s = useScenarioStore.getState();
      const dragging = s.drawingZone && s.draftZone ? s.drawingZone : null;
      for (const side of SIDES) {
        const { fill, line } = entities.get(side)!;
        if (dragging === side) {
          if (dynamic === side) continue;
          fill.rectangle!.coordinates = new CallbackProperty(() => toRectangle(boxOf(side)), false);
          line.polyline!.positions = new CallbackProperty(() => ring(boxOf(side)), false);
        } else {
          fill.rectangle!.coordinates = new ConstantProperty(toRectangle(s.zones[side]));
          line.polyline!.positions = new ConstantProperty(ring(s.zones[side]));
        }
      }
      dynamic = dragging;
    };

    apply();
    const unsubscribe = useScenarioStore.subscribe((s, prev) => {
      if (s.zones !== prev.zones || s.drawingZone !== prev.drawingZone || (s.draftZone === null) !== (prev.draftZone === null)) apply();
    });
    return () => {
      unsubscribe();
      if (viewer.isDestroyed()) return;
      for (const { fill, line } of entities.values()) {
        viewer.entities.remove(fill);
        viewer.entities.remove(line);
      }
    };
  }, [viewer]);

  return null;
}

function toRectangle(b: BBox): Rectangle {
  return Rectangle.fromDegrees(b.west, b.south, b.east, b.north);
}

/** Closed outline of a box. */
function ring(b: BBox): Cartesian3[] {
  const h = LIFT_M;
  return Cartesian3.fromDegreesArrayHeights([b.west, b.south, h, b.east, b.south, h, b.east, b.north, h, b.west, b.north, h, b.west, b.south, h]);
}

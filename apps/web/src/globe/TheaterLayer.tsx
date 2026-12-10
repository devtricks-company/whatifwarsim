import { expandBBoxKm, type BBox } from "@whatifsim/geo";
import {
  ArcType,
  CallbackProperty,
  Cartesian3,
  Color,
  ConstantProperty,
  Math as CesiumMath,
  PolylineDashMaterialProperty,
  Rectangle,
  type Entity,
  type Viewer,
} from "cesium";
import { useEffect } from "react";
import { useScenarioStore } from "../state/scenarioStore";
import { getMapMode } from "./createViewer";

const TARGET_COLOR = Color.fromCssColorString("#d4a72c");
const THEATER_COLOR = Color.fromCssColorString("#c9d3dd");

/**
 * With real terrain (Cesium ion) the outlines are clamped to the ground so they
 * follow hills. Without it the globe is a smooth ellipsoid, and Cesium's ground
 * polylines show 1–2 px kinks there when zoomed out; plain polylines a little
 * above the surface draw clean lines instead (at height 0 they z-fight with the
 * globe). Ground clamping in ion mode may still kink slightly at a distance.
 */
const OUTLINE_ON_TERRAIN = getMapMode() === "ion";
const OUTLINE_LIFT_M = OUTLINE_ON_TERRAIN ? 0 : 20;

/**
 * Draws the target area (solid outline + light fill) and the theater (dashed
 * outline). Geometry is dynamic only while a box is being dragged; otherwise
 * it is rebuilt only when the store changes.
 */
export function TheaterLayer({ viewer }: { viewer: Viewer }) {
  useEffect(() => {
    const ground = OUTLINE_ON_TERRAIN
      ? ({ clampToGround: true, arcType: ArcType.RHUMB } as const)
      : ({ clampToGround: false, arcType: ArcType.RHUMB, granularity: CesiumMath.toRadians(0.05) } as const);
    const targetFill = viewer.entities.add({
      id: "target-area-fill",
      rectangle: { coordinates: Rectangle.fromDegrees(0, 0, 1, 1), material: TARGET_COLOR.withAlpha(0.1), show: false },
    });
    const targetLine = viewer.entities.add({
      id: "target-area-outline",
      polyline: { ...ground, positions: [], width: 3, material: TARGET_COLOR, show: false },
    });
    const theaterLine = viewer.entities.add({
      id: "theater-outline",
      polyline: {
        ...ground,
        positions: [],
        width: 2,
        material: new PolylineDashMaterialProperty({ color: THEATER_COLOR, dashLength: 16 }),
        show: false,
      },
    });

    const draftTarget = () => useScenarioStore.getState().draftArea;
    const draftTheater = () => {
      const s = useScenarioStore.getState();
      return s.draftArea ? expandBBoxKm(s.draftArea, s.marginKm) : null;
    };

    let dynamic = false;
    const apply = () => {
      const s = useScenarioStore.getState();
      if (s.draftArea) {
        if (dynamic) return;
        dynamic = true;
        setBox(targetFill, targetLine, new CallbackProperty(() => toRectangle(draftTarget()), false), new CallbackProperty(() => ring(draftTarget()), false));
        setLine(theaterLine, new CallbackProperty(() => ring(draftTheater()), false));
        return;
      }
      dynamic = false;
      const target = s.targetArea;
      const theater = s.theater?.theater ?? null;
      if (target) setBox(targetFill, targetLine, new ConstantProperty(toRectangle(target)), new ConstantProperty(ring(target)));
      else hide(targetFill, targetLine);
      if (theater) setLine(theaterLine, new ConstantProperty(ring(theater)));
      else hide(theaterLine);
    };

    apply();
    const unsubscribe = useScenarioStore.subscribe((s, prev) => {
      if (s.draftArea !== prev.draftArea || s.targetArea !== prev.targetArea || s.theater !== prev.theater) apply();
    });

    return () => {
      unsubscribe();
      if (viewer.isDestroyed()) return;
      for (const e of [targetFill, targetLine, theaterLine]) viewer.entities.remove(e);
    };
  }, [viewer]);

  return null;
}

function setBox(fill: Entity, line: Entity, coordinates: CallbackProperty | ConstantProperty, positions: CallbackProperty | ConstantProperty): void {
  fill.rectangle!.coordinates = coordinates;
  fill.rectangle!.show = new ConstantProperty(true);
  setLine(line, positions);
}

function setLine(line: Entity, positions: CallbackProperty | ConstantProperty): void {
  line.polyline!.positions = positions;
  line.polyline!.show = new ConstantProperty(true);
}

function hide(...entities: Entity[]): void {
  for (const e of entities) {
    if (e.rectangle) e.rectangle.show = new ConstantProperty(false);
    if (e.polyline) e.polyline.show = new ConstantProperty(false);
  }
}

function toRectangle(b: BBox | null): Rectangle {
  return b ? Rectangle.fromDegrees(b.west, b.south, b.east, b.north) : Rectangle.fromDegrees(0, 0, 0.001, 0.001);
}

/** Closed outline of a box. */
function ring(b: BBox | null): Cartesian3[] {
  if (!b) return [];
  const h = OUTLINE_LIFT_M;
  return Cartesian3.fromDegreesArrayHeights([b.west, b.south, h, b.east, b.south, h, b.east, b.north, h, b.west, b.north, h, b.west, b.south, h]);
}

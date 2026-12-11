import {
  Cartesian3,
  CallbackProperty,
  Color,
  ColorMaterialProperty,
  LabelStyle,
  PolygonHierarchy,
  PolylineDashMaterialProperty,
  VerticalOrigin,
  type Entity,
  type Viewer,
} from "cesium";
import { useEffect } from "react";
import { minefieldLabel, minefieldVisible } from "../run/fogView";
import { useRunStore } from "../state/runStore";
import type { MinefieldView, SimSnapshot } from "../workers/protocol";
import { circle } from "./SensorRingLayer";
import { SIDE_COLORS } from "./UnitLayer";

const RING_POINTS = 72;

/**
 * Draws minefields: a translucent circle in the laying side's colour with a
 * dashed edge, labelled with the mines left. A side sees its own fields, and
 * the enemy's once it has found them (without knowing how many mines are
 * left in them).
 */
export function MinefieldLayer({ viewer }: { viewer: Viewer }) {
  // Changes only when fields are laid or cleared, not as their mines are counted down.
  const fieldKey = useRunStore((s) => (s.snapshot ? s.snapshot.minefields.map((f) => `${f.id}:${f.side}`).join("|") : ""));

  useEffect(() => {
    if (!fieldKey) return;
    const snapshot = useRunStore.getState().snapshot;
    if (!snapshot) return;
    const entities: Entity[] = snapshot.minefields.map((f) => {
      const ring = circle(f.position, f.radiusM, RING_POINTS);
      const color = SIDE_COLORS[f.side];
      const show = new CallbackProperty(() => shown(f.id), false);
      return viewer.entities.add({
        id: `minefield:${f.id}`,
        position: Cartesian3.fromDegrees(f.position.lon, f.position.lat, 0),
        polygon: {
          show,
          hierarchy: new PolygonHierarchy(Cartesian3.fromDegreesArray(ring.flatMap((p) => [p.lon, p.lat]))),
          material: new ColorMaterialProperty(color.withAlpha(0.14)),
          height: 0,
        },
        polyline: {
          show,
          positions: Cartesian3.fromDegreesArray(ring.flatMap((p) => [p.lon, p.lat])),
          width: 2,
          material: new PolylineDashMaterialProperty({ color: color.withAlpha(0.9), dashLength: 12 }),
        },
        label: {
          show,
          text: new CallbackProperty(() => labelOf(f.id), false),
          font: "11px system-ui, sans-serif",
          fillColor: Color.WHITE,
          outlineColor: Color.BLACK,
          outlineWidth: 3,
          style: LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: VerticalOrigin.CENTER,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    });
    return () => {
      if (viewer.isDestroyed()) return;
      for (const e of entities) viewer.entities.remove(e);
    };
  }, [viewer, fieldKey]);

  return null;
}

function shown(id: string): boolean {
  const f = current(id);
  return f !== undefined && minefieldVisible(useRunStore.getState().view, f);
}

function labelOf(id: string): string {
  const f = current(id);
  return f ? minefieldLabel(useRunStore.getState().view, f) : "";
}

function current(id: string): MinefieldView | undefined {
  const snapshot = useRunStore.getState().snapshot;
  return snapshot ? fieldIndex(snapshot).get(id) : undefined;
}

const indexCache = new WeakMap<SimSnapshot, Map<string, MinefieldView>>();

function fieldIndex(snapshot: SimSnapshot): Map<string, MinefieldView> {
  let index = indexCache.get(snapshot);
  if (!index) {
    index = new Map(snapshot.minefields.map((f) => [f.id, f]));
    indexCache.set(snapshot, index);
  }
  return index;
}

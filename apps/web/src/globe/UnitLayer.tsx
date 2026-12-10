import {
  CallbackPositionProperty,
  CallbackProperty,
  Cartesian2,
  Cartesian3,
  Color,
  DistanceDisplayCondition,
  HeightReference,
  LabelStyle,
  Rectangle,
  VerticalOrigin,
  type Entity,
  type Viewer,
} from "cesium";
import type { GeoPoint, SideId } from "@whatifsim/sim";
import { useEffect, useRef } from "react";
import { labelMaxDistanceM, operationBBox } from "../run/operationArea";
import { useRunStore } from "../state/runStore";
import type { SimSnapshot, UnitView } from "../workers/protocol";

/** Neutral side colours: neither side is styled as the "good guys". */
export const SIDE_COLORS: Record<SideId, Color> = {
  attacker: Color.fromCssColorString("#e8743b"),
  defender: Color.fromCssColorString("#3fa7d6"),
};

/** Draws the current run's units, interpolated smoothly between simulation ticks. The selected unit is drawn larger with a white outline. */
export function UnitLayer({ viewer }: { viewer: Viewer }) {
  const runId = useRunStore((s) => s.runId);
  // Changes only when units appear or disappear, not on every snapshot.
  const unitKey = useRunStore((s) => (s.snapshot ? s.snapshot.units.map((u) => `${u.id}:${u.side}:${u.name}`).join("|") : ""));
  const flownRunId = useRef<number | null>(null);

  useEffect(() => {
    const snapshot = useRunStore.getState().snapshot;
    if (!snapshot || snapshot.units.length === 0) return;
    const area = operationBBox(snapshot.units);
    const labelCondition = new DistanceDisplayCondition(0, labelMaxDistanceM(area));
    const entities: Entity[] = snapshot.units.map((u) =>
      viewer.entities.add({
        id: `unit:${u.id}`,
        name: u.name,
        position: new CallbackPositionProperty((_time, result) => displayPosition(u.id, result), false),
        point: {
          pixelSize: new CallbackProperty(() => (isSelected(u.id) ? 16 : 12), false),
          color: SIDE_COLORS[u.side],
          outlineColor: new CallbackProperty(() => (isSelected(u.id) ? Color.WHITE : Color.BLACK), false),
          outlineWidth: 2,
          heightReference: HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: u.name,
          font: "12px system-ui, sans-serif",
          fillColor: Color.WHITE,
          outlineColor: Color.BLACK,
          outlineWidth: 3,
          style: LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: VerticalOrigin.BOTTOM,
          pixelOffset: new Cartesian2(0, -12),
          heightReference: HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
          // Zoomed far out, nearby labels pile on top of each other: show only the dots.
          distanceDisplayCondition: labelCondition,
        },
      }),
    );

    if (runId !== null && flownRunId.current !== runId) {
      flownRunId.current = runId;
      viewer.camera.flyTo({ destination: Rectangle.fromDegrees(area.west, area.south, area.east, area.north), duration: 1.5 });
    }

    return () => {
      if (viewer.isDestroyed()) return;
      for (const e of entities) viewer.entities.remove(e);
    };
  }, [viewer, unitKey, runId]);

  return null;
}

function isSelected(id: string): boolean {
  return useRunStore.getState().selectedUnitId === id;
}

/** Position to draw now: between the last two ticks, advanced locally since the snapshot arrived. */
function displayPosition(id: string, result?: Cartesian3): Cartesian3 | undefined {
  const p = displayLonLat(id);
  return p ? Cartesian3.fromDegrees(p.lon, p.lat, 0, undefined, result) : undefined;
}

/** Where a unit is drawn right now (shared with the route lines so they start at the unit). */
export function displayLonLat(id: string): GeoPoint | undefined {
  const { snapshot, receivedAt } = useRunStore.getState();
  if (!snapshot) return undefined;
  const unit = unitIndex(snapshot).get(id);
  if (!unit) return undefined;
  let alpha = snapshot.alpha;
  if (snapshot.running) alpha += ((performance.now() - receivedAt) / 1000) * (snapshot.speed / snapshot.tickSeconds);
  alpha = Math.min(1, Math.max(0, alpha));
  return {
    lon: unit.prevPosition.lon + (unit.position.lon - unit.prevPosition.lon) * alpha,
    lat: unit.prevPosition.lat + (unit.position.lat - unit.prevPosition.lat) * alpha,
  };
}

const indexCache = new WeakMap<SimSnapshot, Map<string, UnitView>>();

export function unitIndex(snapshot: SimSnapshot): Map<string, UnitView> {
  let index = indexCache.get(snapshot);
  if (!index) {
    index = new Map(snapshot.units.map((u) => [u.id, u]));
    indexCache.set(snapshot, index);
  }
  return index;
}

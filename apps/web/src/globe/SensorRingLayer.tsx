import { ArcType, CallbackProperty, Color, PolylineDashMaterialProperty, Math as CesiumMath, type Cartesian3, type Viewer } from "cesium";
import type { GeoPoint } from "@whatifsim/sim";
import { useEffect } from "react";
import { atBase } from "../run/flights";
import { bestSensor } from "../run/sensorView";
import { useRunStore } from "../state/runStore";
import { lifted } from "./RouteLayer";
import { displayLonLat, SIDE_COLORS, unitIndex } from "./UnitLayer";

/** Points on the ring; enough for it to look round at any zoom that shows it whole. */
const RING_POINTS = 96;

/**
 * A dashed ring around the selected unit at the range of its best sensor:
 * the furthest it can spot a large target in the open. Smaller targets, cover
 * and hills (line of sight) bring that in.
 */
export function SensorRingLayer({ viewer }: { viewer: Viewer }) {
  const ringKey = useRunStore((s) => {
    const unit = s.snapshot && s.selectedUnitId ? unitIndex(s.snapshot).get(s.selectedUnitId) : undefined;
    // A flight on the ground sees nothing.
    const sensor = unit && !atBase(unit) ? bestSensor(unit) : null;
    return unit && sensor ? `${unit.id}:${unit.side}:${sensor.rangeM}` : "";
  });

  useEffect(() => {
    if (!ringKey) return;
    const [id, side, range] = ringKey.split(":") as [string, "attacker" | "defender", string];
    const rangeM = Number(range);
    const material = new PolylineDashMaterialProperty({ color: SIDE_COLORS[side].withAlpha(0.85), dashLength: 12 });
    const entity = viewer.entities.add({
      id: `sensor-ring:${id}`,
      polyline: {
        positions: new CallbackProperty(() => ringPositions(id, rangeM), false),
        width: 1.5,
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

export function ringPositions(id: string, rangeM: number): Cartesian3[] {
  const center = displayLonLat(id);
  if (!center) return [];
  const theater = useRunStore.getState().theater;
  return circle(center, rangeM, RING_POINTS).map((p) => lifted(p, theater));
}

const EARTH_RADIUS_M = 6_371_008.8;

/** `n` + 1 points (closed) on a circle of `radiusM` around `c` on the sphere. */
export function circle(c: GeoPoint, radiusM: number, n: number): GeoPoint[] {
  const d = radiusM / EARTH_RADIUS_M;
  const lat1 = CesiumMath.toRadians(c.lat);
  const lon1 = CesiumMath.toRadians(c.lon);
  const out: GeoPoint[] = [];
  for (let k = 0; k <= n; k++) {
    const brg = (2 * Math.PI * k) / n;
    const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(brg));
    const lon2 = lon1 + Math.atan2(Math.sin(brg) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
    out.push({ lon: CesiumMath.toDegrees(lon2), lat: CesiumMath.toDegrees(lat2) });
  }
  return out;
}

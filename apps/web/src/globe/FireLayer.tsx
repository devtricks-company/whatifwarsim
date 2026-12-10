import { ArcType, CallbackProperty, ColorMaterialProperty, Math as CesiumMath, PolylineDashMaterialProperty, type Cartesian3, type Viewer } from "cesium";
import { useEffect } from "react";
import { useRunStore } from "../state/runStore";
import { lifted } from "./RouteLayer";
import { drawnLonLat, SIDE_COLORS, sightOf, unitIndex } from "./UnitLayer";

/**
 * A line from each unit to each target it is engaging (latest combat round):
 * solid for direct fire, dashed for artillery, in the shooter's colour. When
 * two units fire at each other each line stops halfway, so an exchange of fire
 * shows as one line in two colours. In one side's view a side sees its own
 * fire, and enemy fire only from units it can see.
 */
export function FireLayer({ viewer }: { viewer: Viewer }) {
  // Changes only when who fires at whom changes.
  const fireKey = useRunStore((s) =>
    s.snapshot ? s.snapshot.units.flatMap((u) => u.firing.map((f) => `${u.id}>${f.target}>${f.indirect ? 1 : 0}`)).join("|") : "",
  );

  useEffect(() => {
    if (!fireKey) return;
    const snapshot = useRunStore.getState().snapshot;
    if (!snapshot) return;
    const units = unitIndex(snapshot);
    const keys = fireKey.split("|");
    const all = new Set(keys);
    const entities = keys.map((key) => {
      const [shooter, target, indirect] = key.split(">") as [string, string, string];
      const half = all.has(`${target}>${shooter}>${indirect}`);
      const side = units.get(shooter)?.side ?? "attacker";
      const color = SIDE_COLORS[side].withAlpha(0.9);
      const material = indirect === "1" ? new PolylineDashMaterialProperty({ color, dashLength: 10 }) : new ColorMaterialProperty(color);
      return viewer.entities.add({
        id: `fire:${key}`,
        polyline: {
          show: new CallbackProperty(() => visible(shooter, target), false),
          positions: new CallbackProperty(() => linePositions(shooter, target, half), false),
          width: indirect === "1" ? 1.5 : 2.5,
          material,
          depthFailMaterial: material,
          arcType: ArcType.GEODESIC,
          granularity: CesiumMath.toRadians(0.01),
        },
      });
    });
    return () => {
      if (viewer.isDestroyed()) return;
      for (const e of entities) viewer.entities.remove(e);
    };
  }, [viewer, fireKey]);

  return null;
}

function visible(shooter: string, target: string): boolean {
  const { view, snapshot } = useRunStore.getState();
  if (!snapshot) return false;
  if (view === "all") return true;
  const s = unitIndex(snapshot).get(shooter);
  if (!s) return false;
  // Own fire is always known; enemy fire only when the shooter is in sight.
  if (s.side === view) return sightOf(target).kind !== "hidden";
  return sightOf(shooter).kind === "inSight";
}

/** From the shooter to the target, or only to the midpoint when `half`. */
function linePositions(shooter: string, target: string, half: boolean): Cartesian3[] {
  const a = drawnLonLat(shooter);
  const b = drawnLonLat(target);
  if (!a || !b) return [];
  const end = half ? { lon: (a.lon + b.lon) / 2, lat: (a.lat + b.lat) / 2 } : b;
  const theater = useRunStore.getState().theater;
  return [lifted(a, theater), lifted(end, theater)];
}

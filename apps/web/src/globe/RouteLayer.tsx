import { cellIndexAt, type TheaterGrid } from "@whatifsim/geo";
import type { GeoPoint } from "@whatifsim/sim";
import {
  ArcType,
  CallbackProperty,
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
import { useRunStore } from "../state/runStore";
import { atBase } from "../run/flights";
import { remainingLonLats } from "../run/routes";
import type { OrderView, SimSnapshot } from "../workers/protocol";
import { getMapMode } from "./createViewer";
import { displayLonLat, SIDE_COLORS, unitIndex } from "./UnitLayer";

/**
 * Lines are drawn a little above the ground: on the offline globe (a smooth
 * ellipsoid) at 20 m, so they do not flicker against it; on real terrain at the
 * baked grid's elevation + 20 m. Where a hill still hides a line it is drawn
 * through the hill (depth-fail material) rather than disappearing.
 */
const LIFT_M = 20;
const ON_TERRAIN = getMapMode() === "ion";
/** Long straight segments are split about every kilometre so they follow the curve of the Earth. */
const GRANULARITY = CesiumMath.toRadians(0.01);
const BLOCKED_COLOR = Color.fromCssColorString("#ff8a80");

/**
 * Draws every unit's remaining route (current order, then queued ones), from
 * where the unit is drawn now. The selected unit's route is bright and
 * its stops are marked and numbered; the others are faint.
 */
export function RouteLayer({ viewer }: { viewer: Viewer }) {
  const unitKey = useRunStore((s) => (s.snapshot ? s.snapshot.units.map((u) => `${u.id}:${u.side}`).join("|") : ""));
  const stopsKey = useRunStore(selectedStopsKey);

  useEffect(() => {
    const snapshot = useRunStore.getState().snapshot;
    if (!snapshot) return;
    const entities: Entity[] = snapshot.units.map((u) => {
      const material = new ColorMaterialProperty(
        new CallbackProperty(() => SIDE_COLORS[u.side].withAlpha(useRunStore.getState().selectedUnitId === u.id ? 0.95 : 0.4), false),
      );
      return viewer.entities.add({
        id: `route:${u.id}`,
        polyline: {
          // A side sees only its own routes.
          show: new CallbackProperty(() => {
            const view = useRunStore.getState().view;
            return view === "all" || view === u.side;
          }, false),
          positions: new CallbackProperty(() => routePositions(u.id), false),
          width: new CallbackProperty(() => (useRunStore.getState().selectedUnitId === u.id ? 3 : 2), false),
          material,
          depthFailMaterial: material,
          arcType: ArcType.GEODESIC,
          granularity: GRANULARITY,
        },
      });
    });
    return () => {
      if (viewer.isDestroyed()) return;
      for (const e of entities) viewer.entities.remove(e);
    };
  }, [viewer, unitKey]);

  useEffect(() => {
    if (!stopsKey) return;
    const { snapshot, selectedUnitId, paths, theater } = useRunStore.getState();
    const unit = snapshot && selectedUnitId ? unitIndex(snapshot).get(selectedUnitId) : undefined;
    if (!unit) return;
    const entities = unit.orders.flatMap((o, k) => {
      // An engaged attack has no route left: the fire line shows what it is doing.
      if (k === 0 && o.engaged) return [];
      const end = paths[o.id]?.at(-1) ?? o.to;
      return viewer.entities.add({
        id: `stop:${o.id}`,
        position: lifted(end, theater),
        point: {
          pixelSize: 9,
          color: o.blocked ? BLOCKED_COLOR : SIDE_COLORS[unit.side],
          outlineColor: Color.WHITE,
          outlineWidth: 1.5,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: routeLabel(o, k),
          font: "11px system-ui, sans-serif",
          fillColor: Color.WHITE,
          outlineColor: Color.BLACK,
          outlineWidth: 3,
          style: LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: VerticalOrigin.BOTTOM,
          pixelOffset: new Cartesian2(0, -8),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    });
    return () => {
      if (viewer.isDestroyed()) return;
      for (const e of entities) viewer.entities.remove(e);
    };
  }, [viewer, stopsKey]);

  return null;
}

/** Changes whenever the selected unit's stops change (or another unit is selected). */
function selectedStopsKey(s: ReturnType<typeof useRunStore.getState>): string {
  const unit = s.snapshot && s.selectedUnitId ? unitIndex(s.snapshot).get(s.selectedUnitId) : undefined;
  if (!unit) return "";
  return `${unit.id}|${unit.orders.map((o) => `${o.id}:${o.blocked ? 1 : 0}:${o.engaged ? 1 : 0}:${s.paths[o.id]?.length ?? 0}`).join(",")}`;
}

/** The unit's drawn position followed by the rest of its route. */
function routePositions(id: string): Cartesian3[] {
  const { snapshot, paths, theater } = useRunStore.getState();
  if (!snapshot) return [];
  // A flight on the ground keeps its orders for its next sortie; its route is drawn once it takes off.
  const unit = unitIndex(snapshot).get(id);
  if (unit && atBase(unit)) return [];
  const rest = remainingRoute(snapshot, paths, theater).get(id);
  const head = displayLonLat(id);
  if (!rest || rest.length === 0 || !head) return [];
  return [lifted(head, theater), ...rest];
}

const routeCache = new WeakMap<SimSnapshot, Map<string, Cartesian3[]>>();

/** Route points still ahead of each unit, as globe positions; computed once per snapshot. */
function remainingRoute(snapshot: SimSnapshot, paths: Record<string, GeoPoint[]>, theater: TheaterGrid | null): Map<string, Cartesian3[]> {
  let routes = routeCache.get(snapshot);
  if (!routes) {
    routes = new Map(snapshot.units.map((u) => [u.id, remainingLonLats(u, paths).map((p) => lifted(p, theater))]));
    routeCache.set(snapshot, routes);
  }
  return routes;
}

/** A point on the map as a globe position a little above the ground (see LIFT_M). */
export function lifted(p: GeoPoint, theater: TheaterGrid | null): Cartesian3 {
  let ground = 0;
  if (ON_TERRAIN && theater) {
    const i = cellIndexAt(theater, p);
    if (i >= 0) ground = Math.max(0, theater.elevation[i]!);
  }
  return Cartesian3.fromDegrees(p.lon, p.lat, ground + LIFT_M);
}

/** What an order's end point is labelled with: its place in the queue, and what happens there. */
const KIND_LABELS: Partial<Record<OrderView["kind"], string>> = {
  attack: "attack",
  patrol: "patrol",
  layMines: "lay mines",
  land: "land troops",
  embark: "embark",
  pickup: "pick up",
};

function routeLabel(o: Pick<OrderView, "kind" | "blocked">, k: number): string {
  const what = KIND_LABELS[o.kind];
  if (what) return `${k + 1} ${what}`;
  return o.blocked ? `${k + 1} (closest reachable point)` : `${k + 1}`;
}

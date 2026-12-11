import { CallbackPositionProperty, CallbackProperty, Cartesian2, Cartesian3, Color, HeightReference, LabelStyle, VerticalOrigin, type Entity, type Viewer } from "cesium";
import type { GeoPoint, SideId } from "@whatifsim/sim";
import { useEffect } from "react";
import { missileVisible } from "../run/fogView";
import { useRunStore } from "../state/runStore";
import type { MissileView, SimSnapshot } from "../workers/protocol";
import { SIDE_COLORS } from "./UnitLayer";

/**
 * Draws missiles in flight: each salvo as a slim dart in the firing side's
 * colour, pointing where it flies and moving smoothly between ticks, labelled
 * with how many missiles are left in it. In one side's view the side sees its
 * own salvos, and the enemy's only while one of its units has them on a
 * sensor.
 */
export function MissileLayer({ viewer }: { viewer: Viewer }) {
  // Changes only when salvos are fired or end, not on every snapshot.
  const missileKey = useRunStore((s) => (s.snapshot ? s.snapshot.missiles.map((m) => `${m.id}:${m.side}`).join("|") : ""));

  useEffect(() => {
    if (!missileKey) return;
    const snapshot = useRunStore.getState().snapshot;
    if (!snapshot) return;
    const entities: Entity[] = snapshot.missiles.map((m) => {
      let heading = 0;
      return viewer.entities.add({
        id: `missile:${m.id}`,
        position: new CallbackPositionProperty((_time, result) => {
          const p = drawnLonLat(m.id);
          return p ? Cartesian3.fromDegrees(p.lon, p.lat, 0, undefined, result) : undefined;
        }, false),
        billboard: {
          show: new CallbackProperty(() => shown(m.id), false),
          image: missileIcon(m.side),
          // Cesium turns billboards counter-clockwise; a heading turns clockwise from north.
          rotation: new CallbackProperty(() => {
            heading = headingOf(m.id) ?? heading;
            return -heading;
          }, false),
          heightReference: HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          show: new CallbackProperty(() => shown(m.id), false),
          text: new CallbackProperty(() => `×${current(m.id)?.count ?? m.count}`, false),
          font: "11px system-ui, sans-serif",
          fillColor: Color.WHITE,
          outlineColor: Color.BLACK,
          outlineWidth: 3,
          style: LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: VerticalOrigin.BOTTOM,
          pixelOffset: new Cartesian2(10, -6),
          heightReference: HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    });
    return () => {
      if (viewer.isDestroyed()) return;
      for (const e of entities) viewer.entities.remove(e);
    };
  }, [viewer, missileKey]);

  return null;
}

function shown(id: string): boolean {
  const m = current(id);
  return m !== undefined && missileVisible(useRunStore.getState().view, m);
}

const iconCache = new Map<SideId, string>();

/** A slim dart pointing up, in the side's colour. */
function missileIcon(side: SideId): string {
  let url = iconCache.get(side);
  if (!url) {
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="20" viewBox="0 0 14 20">` +
      `<path d="M7 1 L10 8 L10 15 L12.5 19 L1.5 19 L4 15 L4 8 Z" fill="${SIDE_COLORS[side].toCssHexString()}" ` +
      `stroke="#ffffff" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    iconCache.set(side, url);
  }
  return url;
}

/** Where a salvo is drawn right now: between its last two positions, by how far the run has got into the tick. */
function drawnLonLat(id: string): GeoPoint | undefined {
  const { snapshot, receivedAt } = useRunStore.getState();
  const m = snapshot ? missileIndex(snapshot).get(id) : undefined;
  if (!snapshot || !m) return undefined;
  let alpha = snapshot.alpha;
  if (snapshot.running) alpha += ((performance.now() - receivedAt) / 1000) * (snapshot.speed / snapshot.tickSeconds);
  alpha = Math.min(1, Math.max(0, alpha));
  return {
    lon: m.prevPosition.lon + (m.position.lon - m.prevPosition.lon) * alpha,
    lat: m.prevPosition.lat + (m.position.lat - m.prevPosition.lat) * alpha,
  };
}

/** Which way a salvo flew in the last tick, radians clockwise from north; undefined when it has not moved yet. */
function headingOf(id: string): number | undefined {
  const m = current(id);
  if (!m) return undefined;
  const toRad = Math.PI / 180;
  const dLon = (m.position.lon - m.prevPosition.lon) * toRad;
  const lat1 = m.prevPosition.lat * toRad;
  const lat2 = m.position.lat * toRad;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return Math.abs(x) + Math.abs(y) < 1e-12 ? undefined : Math.atan2(y, x);
}

function current(id: string): MissileView | undefined {
  const snapshot = useRunStore.getState().snapshot;
  return snapshot ? missileIndex(snapshot).get(id) : undefined;
}

const indexCache = new WeakMap<SimSnapshot, Map<string, MissileView>>();

function missileIndex(snapshot: SimSnapshot): Map<string, MissileView> {
  let index = indexCache.get(snapshot);
  if (!index) {
    index = new Map(snapshot.missiles.map((m) => [m.id, m]));
    indexCache.set(snapshot, index);
  }
  return index;
}

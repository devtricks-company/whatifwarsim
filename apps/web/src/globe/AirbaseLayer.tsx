import { CallbackProperty, Cartesian2, Cartesian3, Color, HeightReference, LabelStyle, VerticalOrigin, type Entity, type Viewer } from "cesium";
import type { SideId } from "@whatifsim/sim";
import { useEffect } from "react";
import { airbaseLabel, airbasesOf } from "../run/flights";
import { useRunStore } from "../state/runStore";
import { SIDE_COLORS } from "./UnitLayer";

const ICON_SIZE = 16;

/**
 * A square marker at each airbase, labelled with the flights on the ground
 * there. A side sees only its own airbases; the spectator sees all of them.
 */
export function AirbaseLayer({ viewer }: { viewer: Viewer }) {
  // Changes only when bases appear or disappear, not on every snapshot.
  const basesKey = useRunStore((s) =>
    s.snapshot
      ? airbasesOf(s.snapshot)
          .map((b) => `${b.side}:${b.position.lon}:${b.position.lat}:${b.flights.join(",")}`)
          .join("|")
      : "",
  );

  useEffect(() => {
    const snapshot = useRunStore.getState().snapshot;
    if (!snapshot) return;
    const entities: Entity[] = airbasesOf(snapshot).map((base, k) => {
      const show = new CallbackProperty(() => {
        const view = useRunStore.getState().view;
        return view === "all" || view === base.side;
      }, false);
      return viewer.entities.add({
        id: `airbase:${base.side}:${k}`,
        position: Cartesian3.fromDegrees(base.position.lon, base.position.lat),
        billboard: {
          show,
          image: airbaseIcon(base.side),
          width: ICON_SIZE,
          height: ICON_SIZE,
          heightReference: HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          show,
          text: new CallbackProperty(() => {
            const s = useRunStore.getState().snapshot;
            return s ? airbaseLabel(base, s) : "";
          }, false),
          font: "12px system-ui, sans-serif",
          fillColor: Color.WHITE,
          outlineColor: Color.BLACK,
          outlineWidth: 3,
          style: LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: VerticalOrigin.TOP,
          pixelOffset: new Cartesian2(0, 12),
          heightReference: HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    });
    return () => {
      if (viewer.isDestroyed()) return;
      for (const e of entities) viewer.entities.remove(e);
    };
  }, [viewer, basesKey]);

  return null;
}

/** A dark square with a runway across it, edged in the side's colour. */
function airbaseIcon(side: SideId): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${ICON_SIZE}" height="${ICON_SIZE}" viewBox="0 0 16 16">` +
    `<rect x="1" y="1" width="14" height="14" rx="2" fill="#1b2330" stroke="${SIDE_COLORS[side].toCssHexString()}" stroke-width="2"/>` +
    `<path d="M4 12 L12 4" stroke="#ffffff" stroke-width="2" stroke-linecap="round"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

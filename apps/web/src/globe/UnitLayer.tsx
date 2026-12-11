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
import { useEffect } from "react";
import { flightLabelSuffix } from "../run/flights";
import { SIM_RULES } from "../run/simRules";
import { isFixed, supplyLabelSuffix } from "../run/supply";
import { capitalize, contactName, unitSight, type UnitSight } from "../run/fogView";
import { formatSimTime } from "../run/format";
import { labelMaxDistanceM, operationBBox } from "../run/operationArea";
import { useRunStore } from "../state/runStore";
import type { SimSnapshot, UnitView } from "../workers/protocol";

/** Neutral side colours: neither side is styled as the "good guys". */
export const SIDE_COLORS: Record<SideId, Color> = {
  attacker: Color.fromCssColorString("#e8743b"),
  defender: Color.fromCssColorString("#3fa7d6"),
};

const LAST_KNOWN_ALPHA = 0.45;
const LAST_KNOWN_TEXT = Color.fromCssColorString("#b8c0cc");

/** The run the camera last flew to; kept outside the layer, which is taken down while the Editor is open, so coming back does not fly again. */
let flownRunId: number | null = null;

/**
 * Draws the current run's units, interpolated smoothly between simulation
 * ticks: land units as dots, flights as a delta wing (helicopters as a
 * helicopter) pointing where they fly, ships as a hull pointing where they
 * sail, installations as squares.
 * The selected unit is drawn larger with a white outline. Flights on the
 * ground are not drawn (the airbase layer marks their base).
 *
 * In one side's view (fog of war) that side's units are drawn as usual; enemy
 * units appear only once spotted, named by what they look like, and stay
 * faded at their last known position after the side loses sight of them.
 */
export function UnitLayer({ viewer }: { viewer: Viewer }) {
  const runId = useRunStore((s) => s.runId);
  // Changes only when units appear or disappear, not on every snapshot.
  const unitKey = useRunStore((s) => (s.snapshot ? s.snapshot.units.map((u) => `${u.id}:${u.side}:${u.name}`).join("|") : ""));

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
        ...(u.flight
          ? { billboard: headingBillboard(u, u.targetClass === "rotary-wing" ? helicopterIcon : aircraftIcon) }
          : u.mobility === "sea"
            ? { billboard: headingBillboard(u, shipIcon) }
            : isFixed(u)
              ? { billboard: installationBillboard(u) }
              : { point: landPoint(u) }),
        label: {
          show: new CallbackProperty(() => sightOf(u.id).kind !== "hidden", false),
          text: new CallbackProperty(() => labelText(u, sightOf(u.id)), false),
          font: "12px system-ui, sans-serif",
          fillColor: new CallbackProperty(() => (sightOf(u.id).kind === "lastKnown" ? LAST_KNOWN_TEXT : Color.WHITE), false),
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

    if (runId !== null && flownRunId !== runId) {
      flownRunId = runId;
      viewer.camera.flyTo({ destination: Rectangle.fromDegrees(area.west, area.south, area.east, area.north), duration: 1.5 });
    }

    return () => {
      if (viewer.isDestroyed()) return;
      for (const e of entities) viewer.entities.remove(e);
    };
  }, [viewer, unitKey, runId]);

  return null;
}

function landPoint(u: UnitView) {
  return {
    show: new CallbackProperty(() => sightOf(u.id).kind !== "hidden", false),
    pixelSize: new CallbackProperty(() => (isSelected(u.id) ? 16 : 12), false),
    color: new CallbackProperty(() => (sightOf(u.id).kind === "lastKnown" ? SIDE_COLORS[u.side].withAlpha(LAST_KNOWN_ALPHA) : SIDE_COLORS[u.side]), false),
    outlineColor: new CallbackProperty(() => (isSelected(u.id) ? Color.WHITE : Color.BLACK), false),
    outlineWidth: 2,
    heightReference: HeightReference.CLAMP_TO_GROUND,
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
  };
}

/** An icon that points the way the unit last moved (a flight, a ship), turning as it turns. */
function headingBillboard(u: UnitView, icon: (side: SideId, selected: boolean, faded: boolean) => string) {
  let heading = 0;
  return {
    show: new CallbackProperty(() => sightOf(u.id).kind !== "hidden", false),
    image: new CallbackProperty(() => icon(u.side, isSelected(u.id), sightOf(u.id).kind === "lastKnown"), false),
    // Cesium turns billboards counter-clockwise; a heading turns clockwise from north.
    rotation: new CallbackProperty(() => {
      heading = headingOf(u.id) ?? heading;
      return -heading;
    }, false),
    heightReference: HeightReference.CLAMP_TO_GROUND,
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
  };
}

/** A fixed installation (a depot): a square instead of a dot. */
function installationBillboard(u: UnitView) {
  return {
    show: new CallbackProperty(() => sightOf(u.id).kind !== "hidden", false),
    image: new CallbackProperty(() => installationIcon(u.side, isSelected(u.id), sightOf(u.id).kind === "lastKnown"), false),
    heightReference: HeightReference.CLAMP_TO_GROUND,
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
  };
}

const iconCache = new Map<string, string>();

/** A square in the side's colour; larger with a white outline when selected, faded at a last known position. */
export function installationIcon(side: SideId, selected: boolean, faded: boolean): string {
  const key = `installation:${side}:${selected}:${faded}`;
  let url = iconCache.get(key);
  if (!url) {
    const size = selected ? 20 : 16;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 16 16">` +
      `<rect x="2" y="2" width="12" height="12" fill="${SIDE_COLORS[side].toCssHexString()}" fill-opacity="${faded ? LAST_KNOWN_ALPHA : 1}" ` +
      `stroke="${selected ? "#ffffff" : "#000000"}" stroke-width="2"/></svg>`;
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    iconCache.set(key, url);
  }
  return url;
}

/** A delta wing pointing up, in the side's colour; larger with a white outline when selected, faded at a last known position. */
export function aircraftIcon(side: SideId, selected: boolean, faded: boolean): string {
  const key = `${side}:${selected}:${faded}`;
  let url = iconCache.get(key);
  if (!url) {
    const size = selected ? 30 : 24;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">` +
      `<path d="M12 2 L21 20 L12 16 L3 20 Z" fill="${SIDE_COLORS[side].toCssHexString()}" fill-opacity="${faded ? LAST_KNOWN_ALPHA : 1}" ` +
      `stroke="${selected ? "#ffffff" : "#000000"}" stroke-width="2" stroke-linejoin="round"/></svg>`;
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    iconCache.set(key, url);
  }
  return url;
}

/** A helicopter seen from above, nose up, under its rotor, in the side's colour; larger with a white outline when selected, faded at a last known position. */
export function helicopterIcon(side: SideId, selected: boolean, faded: boolean): string {
  const key = `helicopter:${side}:${selected}:${faded}`;
  let url = iconCache.get(key);
  if (!url) {
    const size = selected ? 30 : 24;
    const outline = selected ? "#ffffff" : "#000000";
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">` +
      `<path d="M12 3 C15 3 16 6 16 9 C16 12 14.5 13.5 13 14 L13 22 L11 22 L11 14 C9.5 13.5 8 12 8 9 C8 6 9 3 12 3 Z" ` +
      `fill="${SIDE_COLORS[side].toCssHexString()}" fill-opacity="${faded ? LAST_KNOWN_ALPHA : 1}" stroke="${outline}" stroke-width="1.5" stroke-linejoin="round"/>` +
      `<path d="M3 3 L21 15 M21 3 L3 15" stroke="${outline}" stroke-width="1.5" stroke-linecap="round"/></svg>`;
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    iconCache.set(key, url);
  }
  return url;
}

/** A ship's hull seen from above, bow up, in the side's colour; larger with a white outline when selected, faded at a last known position. */
export function shipIcon(side: SideId, selected: boolean, faded: boolean): string {
  const key = `ship:${side}:${selected}:${faded}`;
  let url = iconCache.get(key);
  if (!url) {
    const size = selected ? 30 : 24;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24">` +
      `<path d="M12 1 L17 8 L17 21 Q12 23.5 7 21 L7 8 Z" fill="${SIDE_COLORS[side].toCssHexString()}" fill-opacity="${faded ? LAST_KNOWN_ALPHA : 1}" ` +
      `stroke="${selected ? "#ffffff" : "#000000"}" stroke-width="2" stroke-linejoin="round"/></svg>`;
    url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    iconCache.set(key, url);
  }
  return url;
}

/** Which way a unit moved in the last tick, radians clockwise from north; undefined when it did not move. */
function headingOf(id: string): number | undefined {
  const u = currentUnit(id);
  if (!u) return undefined;
  const toRad = Math.PI / 180;
  const dLon = (u.position.lon - u.prevPosition.lon) * toRad;
  const lat1 = u.prevPosition.lat * toRad;
  const lat2 = u.position.lat * toRad;
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return Math.abs(x) + Math.abs(y) < 1e-12 ? undefined : Math.atan2(y, x);
}

function isSelected(id: string): boolean {
  return useRunStore.getState().selectedUnitId === id;
}

const HIDDEN: UnitSight = { kind: "hidden" };

/** How a unit appears in the current view. */
export function sightOf(id: string): UnitSight {
  const { snapshot, view } = useRunStore.getState();
  const unit = snapshot ? unitIndex(snapshot).get(id) : undefined;
  return snapshot && unit ? unitSight(snapshot, view, unit) : HIDDEN;
}

function labelText(u: UnitView, sight: UnitSight): string {
  switch (sight.kind) {
    case "inSight":
      return capitalize(contactName(u.targetClass));
    case "lastKnown":
      return `${capitalize(contactName(u.targetClass))} (last seen ${formatSimTime(sight.contact.lastSeen)})`;
    default: {
      // Strength is read from the latest snapshot: the label updates as the unit takes losses.
      const now = currentUnit(u.id) ?? u;
      if (now.elements.length === 0) return u.name;
      const notReady = now.readyAt !== null ? " (not ready)" : "";
      return `${u.name} ${Math.round(now.strength * 100)}%${now.broken ? " (broken)" : ""}${notReady}${flightLabelSuffix(now)}${supplyLabelSuffix(now, SIM_RULES.supply.lowLevel)}`;
    }
  }
}

function currentUnit(id: string): UnitView | undefined {
  const snapshot = useRunStore.getState().snapshot;
  return snapshot ? unitIndex(snapshot).get(id) : undefined;
}

/** Position to draw now (see `drawnLonLat`). */
function displayPosition(id: string, result?: Cartesian3): Cartesian3 | undefined {
  const p = drawnLonLat(id);
  return p ? Cartesian3.fromDegrees(p.lon, p.lat, 0, undefined, result) : undefined;
}

/** Where the current view draws a unit: where it is, or for a lost enemy contact where it was last seen. */
export function drawnLonLat(id: string): GeoPoint | undefined {
  const sight = sightOf(id);
  return sight.kind === "lastKnown" ? sight.contact.position : displayLonLat(id);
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

import type { GeoPoint, ObjectiveState } from "@whatifsim/sim";
import {
  Cartesian2,
  Cartesian3,
  Color,
  ColorMaterialProperty,
  HeightReference,
  LabelStyle,
  PolygonHierarchy,
  PolylineDashMaterialProperty,
  VerticalOrigin,
  type Entity,
  type Viewer,
} from "cesium";
import { useEffect } from "react";
import { objectiveLabel } from "../run/objectives";
import { useRunStore } from "../state/runStore";
import { useScenarioStore } from "../state/scenarioStore";
import { circle } from "./SensorRingLayer";
import { SIDE_COLORS } from "./UnitLayer";

const RING_POINTS = 96;
/** Both sides are inside: drawn in white, dashed. */
const CONTESTED_COLOR = Color.WHITE;

type Drawn = Pick<ObjectiveState, "id" | "name" | "position" | "radiusM"> & Partial<Pick<ObjectiveState, "holder" | "contested">>;

/**
 * Draws objectives: a circle draped on the ground with a light fill and a
 * solid edge in the colour of the side holding it (dashed white while it is
 * contested), named below its southern edge, clear of the units' labels.
 * In the Editor they are the scenario's, all held by the defender at H-hour;
 * in a run, the run's, redrawn as they change hands. Both sides know where
 * the objectives are and who holds them.
 */
export function ObjectiveLayer({ viewer, source }: { viewer: Viewer; source: "scenario" | "run" }) {
  const scenarioObjectives = useScenarioStore((s) => (source === "scenario" ? s.objectives : null));
  // Changes only when a run starts or an objective changes hands.
  const runKey = useRunStore((s) =>
    source === "run" && s.snapshot ? `${s.snapshot.runId}|${s.snapshot.objectives.map((o) => `${o.id}:${o.holder}:${o.contested}`).join("|")}` : "",
  );

  useEffect(() => {
    const drawn: Drawn[] =
      source === "scenario"
        ? (scenarioObjectives ?? []).map((o) => ({ id: o.id, name: o.name, position: o.position, radiusM: o.radiusKm * 1000 }))
        : (useRunStore.getState().snapshot?.objectives ?? []);
    const entities: Entity[] = drawn.map((o) => viewer.entities.add(objectiveEntity(o)));
    return () => {
      if (viewer.isDestroyed()) return;
      for (const e of entities) viewer.entities.remove(e);
    };
  }, [viewer, source, scenarioObjectives, runKey]);

  return null;
}

function objectiveEntity(o: Drawn): Entity.ConstructorOptions {
  const color = o.contested ? CONTESTED_COLOR : SIDE_COLORS[o.holder ?? "defender"];
  const ring = circle(o.position, o.radiusM, RING_POINTS);
  const positions = Cartesian3.fromDegreesArray(ring.flatMap((p) => [p.lon, p.lat]));
  return {
    id: `objective:${o.id}`,
    position: labelPoint(o.position, o.radiusM),
    // No height: draped on the ground (or the terrain), like the deploy zones.
    polygon: { hierarchy: new PolygonHierarchy(positions), material: new ColorMaterialProperty(color.withAlpha(0.12)) },
    polyline: {
      positions,
      clampToGround: true,
      width: 3,
      material: o.contested ? new PolylineDashMaterialProperty({ color, dashLength: 14 }) : new ColorMaterialProperty(color),
    },
    label: {
      text: o.holder ? objectiveLabel({ name: o.name, holder: o.holder, contested: o.contested ?? false }) : o.name,
      font: "bold 12px system-ui, sans-serif",
      fillColor: Color.WHITE,
      outlineColor: Color.BLACK,
      outlineWidth: 3,
      style: LabelStyle.FILL_AND_OUTLINE,
      verticalOrigin: VerticalOrigin.TOP,
      pixelOffset: new Cartesian2(0, 4),
      heightReference: HeightReference.CLAMP_TO_GROUND,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  };
}

/** The southern edge of the circle, where its name goes. */
function labelPoint(c: GeoPoint, radiusM: number): Cartesian3 {
  const south = circle(c, radiusM, 2)[1]!;
  return Cartesian3.fromDegrees(c.lon, south.lat, 0);
}

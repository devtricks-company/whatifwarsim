import { Entity, Rectangle, ScreenSpaceEventHandler, ScreenSpaceEventType, type Cartesian2, type Viewer } from "cesium";
import { useEffect } from "react";
import { flightsAt } from "../scenario/forces";
import { useAppStore } from "../state/appStore";
import { theaterBox, useScenarioStore } from "../state/scenarioStore";
import { pickLonLat } from "./createViewer";
import { AIRBASE_ENTITY_PREFIX, FORCE_ENTITY_PREFIX } from "./ForceLayer";

/** The camera flies to the theater when placing or drawing starts from further away than this many times the theater's size. */
const FAR_FACTOR = 4;

/**
 * Mouse input for the Editor's forces while a unit waits to be placed: a
 * left-click puts it there (onto a friendly carrier, if one is clicked), Esc
 * gives up. Camera controls stay on: Cesium reports a click only when the
 * mouse did not drag. When placing (or drawing a deploy zone) starts with the
 * camera far away, it flies to the theater first.
 */
export function PlaceTool({ viewer }: { viewer: Viewer }) {
  const stage = useAppStore((s) => s.stage);
  const placing = useScenarioStore((s) => s.placing !== null);
  const drawingZone = useScenarioStore((s) => s.drawingZone !== null);
  const active = stage === "editor" && placing;

  // Leaving the editor drops a unit waiting to be placed.
  useEffect(() => {
    if (stage !== "editor" && useScenarioStore.getState().placing) useScenarioStore.getState().cancelPlacing();
  }, [stage]);

  useEffect(() => {
    if (stage === "editor" && (placing || drawingZone)) flyToTheaterIfFar(viewer);
  }, [viewer, stage, placing, drawingZone]);

  useEffect(() => {
    if (!active) return;
    const { scene } = viewer;
    const previousCursor = scene.canvas.style.cursor;
    scene.canvas.style.cursor = "crosshair";
    const handler = new ScreenSpaceEventHandler(scene.canvas);
    handler.setInputAction((e: { position: Cartesian2 }) => {
      const point = pickLonLat(viewer, e.position);
      // A land unit clicked onto a friendly carrier goes aboard: the store picks the carrier among the units clicked on.
      if (!point) return;
      const hits = idsAt(viewer, e.position);
      useScenarioStore.getState().placeAt(point, hits.units, hits.airbases);
    }, ScreenSpaceEventType.LEFT_CLICK);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") useScenarioStore.getState().cancelPlacing();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      handler.destroy();
      if (!viewer.isDestroyed()) scene.canvas.style.cursor = previousCursor;
    };
  }, [viewer, active]);

  return null;
}

/** Ids of the Editor's units and airbases drawn at a screen position, nearest first; an airbase brings the flights based there. */
export function idsAt(viewer: Viewer, position: Cartesian2): { units: string[]; airbases: string[] } {
  const units: string[] = [];
  const airbases: string[] = [];
  const all = useScenarioStore.getState().units;
  for (const picked of viewer.scene.drillPick(position, 8) as unknown[]) {
    const entity = picked && typeof picked === "object" && "id" in picked ? picked.id : undefined;
    const id = entity instanceof Entity ? entity.id : "";
    if (id.startsWith(FORCE_ENTITY_PREFIX)) units.push(...id.slice(FORCE_ENTITY_PREFIX.length).split(","));
    if (id.startsWith(AIRBASE_ENTITY_PREFIX)) {
      const base = id.slice(AIRBASE_ENTITY_PREFIX.length);
      airbases.push(base);
      units.push(...flightsAt(all, base).map((f) => f.id));
    }
  }
  return { units, airbases };
}

export function flyToTheaterIfFar(viewer: Viewer): void {
  const b = theaterBox(useScenarioStore.getState());
  const rect = Rectangle.fromDegrees(b.west, b.south, b.east, b.north);
  const sizeM = Math.hypot(rect.width, rect.height) * 6_371_000;
  if (viewer.camera.positionCartographic.height > FAR_FACTOR * sizeM) viewer.camera.flyTo({ destination: rect, duration: 1.2 });
}

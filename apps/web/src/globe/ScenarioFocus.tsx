import { Rectangle, type Viewer } from "cesium";
import { useEffect } from "react";
import { theaterBox, useScenarioStore } from "../state/scenarioStore";

/** Each time a whole scenario is loaded (opened, new, the demo), the camera flies to its theater. */
export function ScenarioFocus({ viewer }: { viewer: Viewer }) {
  useEffect(
    () =>
      useScenarioStore.subscribe((s, prev) => {
        if (s.loadCount === prev.loadCount || viewer.isDestroyed()) return;
        const b = theaterBox(s);
        viewer.camera.flyTo({ destination: Rectangle.fromDegrees(b.west, b.south, b.east, b.north), duration: 1.5 });
      }),
    [viewer],
  );
  return null;
}

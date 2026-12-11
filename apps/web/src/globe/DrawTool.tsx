import { bboxFromPoints } from "@whatifsim/geo";
import type { Viewer } from "cesium";
import { useEffect } from "react";
import { startRectangleDraw } from "../editor/drawRectangleTool";
import { targetAreaFromCorners } from "../editor/targetArea";
import { useAppStore } from "../state/appStore";
import { useScenarioStore } from "../state/scenarioStore";

/** Runs the box-drawing tool while the editor asks for it: for the target area, or for a side's deploy zone. */
export function DrawTool({ viewer }: { viewer: Viewer }) {
  const drawing = useScenarioStore((s) => s.drawing);
  const drawingZone = useScenarioStore((s) => s.drawingZone);
  const stage = useAppStore((s) => s.stage);
  const inEditor = stage === "editor";
  const mode = !inEditor ? null : drawing ? "target" : drawingZone ? "zone" : null;

  // Leaving the editor cancels a drawing in progress.
  useEffect(() => {
    if (stage === "editor") return;
    const s = useScenarioStore.getState();
    if (s.drawing) s.cancelDrawing();
    if (s.drawingZone) s.cancelZoneDrawing();
  }, [stage]);

  useEffect(() => {
    if (!mode) return;
    const s = useScenarioStore.getState();
    if (mode === "zone") {
      return startRectangleDraw(viewer, {
        onDraft: s.setDraftZone,
        onFinish: (a, b) => s.finishZoneDrawing(bboxFromPoints([a, b])),
        onCancel: s.cancelZoneDrawing,
      });
    }
    return startRectangleDraw(viewer, {
      onDraft: s.setDraftArea,
      onFinish: (a, b) => {
        const result = targetAreaFromCorners(a, b);
        s.finishDrawing(result.ok ? { bbox: result.bbox } : { error: result.error });
      },
      onCancel: s.cancelDrawing,
    });
  }, [viewer, mode, drawingZone]);

  return null;
}

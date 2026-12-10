import type { Viewer } from "cesium";
import { useEffect } from "react";
import { startRectangleDraw } from "../editor/drawRectangleTool";
import { targetAreaFromCorners } from "../editor/targetArea";
import { useAppStore } from "../state/appStore";
import { useScenarioStore } from "../state/scenarioStore";

/** Runs the target-area drawing tool while the editor asks for it. */
export function DrawTool({ viewer }: { viewer: Viewer }) {
  const drawing = useScenarioStore((s) => s.drawing);
  const stage = useAppStore((s) => s.stage);
  const active = drawing && stage === "editor";

  // Leaving the editor cancels a drawing in progress.
  useEffect(() => {
    if (stage !== "editor" && useScenarioStore.getState().drawing) useScenarioStore.getState().cancelDrawing();
  }, [stage]);

  useEffect(() => {
    if (!active) return;
    const { setDraftArea, finishDrawing, cancelDrawing } = useScenarioStore.getState();
    return startRectangleDraw(viewer, {
      onDraft: setDraftArea,
      onFinish: (a, b) => {
        const result = targetAreaFromCorners(a, b);
        finishDrawing(result.ok ? { bbox: result.bbox } : { error: result.error });
      },
      onCancel: cancelDrawing,
    });
  }, [viewer, active]);

  return null;
}

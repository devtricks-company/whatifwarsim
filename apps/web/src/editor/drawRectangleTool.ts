import { bboxFromPoints, type BBox, type LonLat } from "@whatifsim/geo";
import { ScreenSpaceEventHandler, ScreenSpaceEventType, type Cartesian2, type Viewer } from "cesium";
import { pickLonLat } from "../globe/createViewer";

export interface DrawRectangleCallbacks {
  /** The box being dragged, updated on every mouse move. */
  onDraft: (bbox: BBox | null) => void;
  /** Drag finished: the two corners (validation is up to the caller). */
  onFinish: (a: LonLat, b: LonLat) => void;
  /** Esc pressed. */
  onCancel: () => void;
}

/**
 * Drag-to-draw a lon/lat box on the globe. Camera controls are off while the
 * tool is active. Returns a function that stops the tool and restores the camera.
 */
export function startRectangleDraw(viewer: Viewer, { onDraft, onFinish, onCancel }: DrawRectangleCallbacks): () => void {
  const { scene } = viewer;
  const camera = scene.screenSpaceCameraController;
  const previousInputs = camera.enableInputs;
  const previousCursor = scene.canvas.style.cursor;
  camera.enableInputs = false;
  scene.canvas.style.cursor = "crosshair";

  let start: LonLat | null = null;
  let last: LonLat | null = null;

  const handler = new ScreenSpaceEventHandler(scene.canvas);
  handler.setInputAction((e: { position: Cartesian2 }) => {
    start = pickLonLat(viewer, e.position);
    last = start;
  }, ScreenSpaceEventType.LEFT_DOWN);
  handler.setInputAction((e: { endPosition: Cartesian2 }) => {
    if (!start) return;
    last = pickLonLat(viewer, e.endPosition) ?? last;
    if (last) onDraft(bboxFromPoints([start, last]));
  }, ScreenSpaceEventType.MOUSE_MOVE);
  handler.setInputAction((e: { position: Cartesian2 }) => {
    if (!start) return;
    const end = pickLonLat(viewer, e.position) ?? last ?? start;
    const a = start;
    start = null;
    onFinish(a, end);
  }, ScreenSpaceEventType.LEFT_UP);

  const onKey = (e: KeyboardEvent) => {
    if (e.key === "Escape") onCancel();
  };
  window.addEventListener("keydown", onKey);

  return () => {
    window.removeEventListener("keydown", onKey);
    handler.destroy();
    if (!viewer.isDestroyed()) {
      camera.enableInputs = previousInputs;
      scene.canvas.style.cursor = previousCursor;
    }
  };
}

import { useEffect, useRef } from "react";
import { useAppStore } from "../state/appStore";
import { createViewer, trackCursor } from "./createViewer";

export function GlobeView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const setCursor = useAppStore((s) => s.setCursor);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const viewer = createViewer(el);
    const stopTracking = trackCursor(viewer, setCursor);
    return () => {
      stopTracking();
      viewer.destroy();
    };
  }, [setCursor]);

  return <div ref={containerRef} className="globe-container" data-testid="globe" />;
}

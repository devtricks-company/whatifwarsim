import type { Viewer } from "cesium";
import { useEffect, useRef, useState } from "react";
import { useAppStore } from "../state/appStore";
import { AirbaseLayer } from "./AirbaseLayer";
import { createViewer, trackCursor } from "./createViewer";
import { DrawTool } from "./DrawTool";
import { GridOverlay } from "./GridOverlay";
import { OrderTool } from "./OrderTool";
import { FireLayer } from "./FireLayer";
import { MinefieldLayer } from "./MinefieldLayer";
import { MissileLayer } from "./MissileLayer";
import { RouteLayer } from "./RouteLayer";
import { SensorRingLayer } from "./SensorRingLayer";
import { SupplyRingLayer } from "./SupplyRingLayer";
import { TheaterLayer } from "./TheaterLayer";
import { UnitLayer } from "./UnitLayer";

export function GlobeView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const setCursor = useAppStore((s) => s.setCursor);
  const [viewer, setViewer] = useState<Viewer | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const v = createViewer(el);
    const stopTracking = trackCursor(v, setCursor);
    setViewer(v);
    return () => {
      setViewer(null);
      stopTracking();
      v.destroy();
    };
  }, [setCursor]);

  return (
    <>
      <div ref={containerRef} className="globe-container" data-testid="globe" />
      {/* Layers render nothing themselves; each adds and removes its own Cesium entities. */}
      {viewer && (
        <>
          <GridOverlay viewer={viewer} />
          <TheaterLayer viewer={viewer} />
          <DrawTool viewer={viewer} />
          <SensorRingLayer viewer={viewer} />
          <SupplyRingLayer viewer={viewer} />
          <MinefieldLayer viewer={viewer} />
          <RouteLayer viewer={viewer} />
          <FireLayer viewer={viewer} />
          <AirbaseLayer viewer={viewer} />
          <UnitLayer viewer={viewer} />
          <MissileLayer viewer={viewer} />
          <OrderTool viewer={viewer} />
        </>
      )}
    </>
  );
}

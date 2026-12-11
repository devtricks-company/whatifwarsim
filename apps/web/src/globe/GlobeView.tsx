import type { Viewer } from "cesium";
import { useEffect, useRef, useState } from "react";
import { useAppStore } from "../state/appStore";
import { AirbaseLayer } from "./AirbaseLayer";
import { createViewer, trackCursor } from "./createViewer";
import { DrawTool } from "./DrawTool";
import { ForceLayer } from "./ForceLayer";
import { GridOverlay } from "./GridOverlay";
import { OrderTool } from "./OrderTool";
import { ObjectiveLayer } from "./ObjectiveLayer";
import { PlaceTool } from "./PlaceTool";
import { FireLayer } from "./FireLayer";
import { MinefieldLayer } from "./MinefieldLayer";
import { MissileLayer } from "./MissileLayer";
import { RouteLayer } from "./RouteLayer";
import { SensorRingLayer } from "./SensorRingLayer";
import { SupplyRingLayer } from "./SupplyRingLayer";
import { TheaterLayer } from "./TheaterLayer";
import { UnitLayer } from "./UnitLayer";
import { ZoneLayer } from "./ZoneLayer";

export function GlobeView() {
  const containerRef = useRef<HTMLDivElement>(null);
  const setCursor = useAppStore((s) => s.setCursor);
  const editing = useAppStore((s) => s.stage === "editor");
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
      {/*
        Layers render nothing themselves; each adds and removes its own Cesium entities. The Editor shows the scenario
        (deploy zones and the forces at H-hour); every other stage shows the current run.
      */}
      {viewer && (
        <>
          <GridOverlay viewer={viewer} />
          <TheaterLayer viewer={viewer} />
          <DrawTool viewer={viewer} />
          {editing ? (
            <>
              <ZoneLayer viewer={viewer} />
              <ObjectiveLayer viewer={viewer} source="scenario" />
              <ForceLayer viewer={viewer} />
              <PlaceTool viewer={viewer} />
            </>
          ) : (
            <>
              <SensorRingLayer viewer={viewer} />
              <SupplyRingLayer viewer={viewer} />
              <ObjectiveLayer viewer={viewer} source="run" />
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
      )}
    </>
  );
}

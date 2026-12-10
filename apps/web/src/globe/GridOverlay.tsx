import { Rectangle, SingleTileImageryProvider, TextureMagnificationFilter, type ImageryLayer, type Viewer } from "cesium";
import { useEffect } from "react";
import { renderGridCanvas } from "../editor/terrainColors";
import { currentGrid, useScenarioStore } from "../state/scenarioStore";

/** Shows the baked theater grid as a crisp, cell-per-pixel imagery layer draped on the terrain. */
export function GridOverlay({ viewer }: { viewer: Viewer }) {
  const grid = useScenarioStore(currentGrid);
  const show = useScenarioStore((s) => s.showGrid);

  useEffect(() => {
    if (!grid || !show) return;
    let layer: ImageryLayer | null = null;
    let disposed = false;
    const { west, south, east, north } = grid.bbox;
    const url = renderGridCanvas(grid).toDataURL("image/png");
    void SingleTileImageryProvider.fromUrl(url, { rectangle: Rectangle.fromDegrees(west, south, east, north) }).then((provider) => {
      if (disposed || viewer.isDestroyed()) return;
      layer = viewer.imageryLayers.addImageryProvider(provider);
      layer.magnificationFilter = TextureMagnificationFilter.NEAREST;
      layer.alpha = 0.85;
    });
    return () => {
      disposed = true;
      if (layer && !viewer.isDestroyed()) viewer.imageryLayers.remove(layer, true);
    };
  }, [viewer, grid, show]);

  return null;
}

import { ArcGisMapServerImageryProvider, ImageryLayer, type Viewer } from "cesium";
import { useEffect } from "react";
import { useAppStore } from "../state/appStore";
import { BorderImageryProvider } from "./BorderImageryProvider";

/**
 * Esri World Boundaries and Places: a transparent reference map made to sit on World Imagery. It shows thin country and
 * state/province borders and the names of countries, regions and cities; more names appear as you zoom in. Free,
 * no key needed. The provider credits its sources.
 */
const BOUNDARIES_AND_PLACES_URL = "https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer";

/**
 * Shows country borders and place names over the satellite map: bold country borders (see BorderImageryProvider) under
 * Esri's names, both kept above every other imagery layer (such as the baked grid).
 */
export function MapLabelsLayer({ viewer }: { viewer: Viewer }) {
  const show = useAppStore((s) => s.showMapLabels);

  useEffect(() => {
    if (!show) return;
    const layers = viewer.imageryLayers;
    const borders = new ImageryLayer(new BorderImageryProvider());
    // enablePickFeatures off: otherwise every click on the globe sends an "identify" request to Esri.
    const names = ImageryLayer.fromProviderAsync(ArcGisMapServerImageryProvider.fromUrl(BOUNDARIES_AND_PLACES_URL, { enablePickFeatures: false }));
    const ours = [borders, names];
    for (const layer of ours) layers.add(layer);
    // Layers added later (the baked grid overlay) would cover the borders and names: move them back on top, in order.
    const stopListening = layers.layerAdded.addEventListener((added: ImageryLayer) => {
      if (ours.includes(added)) return;
      for (const layer of ours) if (layers.contains(layer)) layers.raiseToTop(layer);
    });
    return () => {
      stopListening();
      if (viewer.isDestroyed()) return;
      for (const layer of ours) if (layers.contains(layer)) layers.remove(layer, true);
    };
  }, [viewer, show]);

  return null;
}

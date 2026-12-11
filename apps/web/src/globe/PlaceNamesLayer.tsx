import { ArcGisMapServerImageryProvider, type ImageryLayer, type Viewer } from "cesium";
import { useEffect } from "react";
import { useAppStore } from "../state/appStore";

/**
 * Esri World Boundaries and Places: a transparent layer made to go over Esri World Imagery, with country and
 * province borders and the names of countries, regions and cities (more of them as the camera comes closer).
 * Free, no key needed; its provider credits its sources. It stays above every other imagery layer, the terrain grid
 * included, so the names can be read over it.
 */
const PLACE_NAMES_URL = "https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer";

export function PlaceNamesLayer({ viewer }: { viewer: Viewer }) {
  const show = useAppStore((s) => s.showPlaceNames);

  useEffect(() => {
    if (!show) return;
    let layer: ImageryLayer | null = null;
    let disposed = false;
    const layers = viewer.imageryLayers;
    const keepOnTop = () => {
      if (layer && layers.indexOf(layer) !== layers.length - 1) layers.raiseToTop(layer);
    };
    // enablePickFeatures off: otherwise every click on the globe sends an "identify" request to Esri.
    void ArcGisMapServerImageryProvider.fromUrl(PLACE_NAMES_URL, { enablePickFeatures: false }).then(
      (provider) => {
        if (disposed || viewer.isDestroyed()) return;
        layer = layers.addImageryProvider(provider);
      },
      // Offline or blocked: the map simply has no names, as before.
      () => undefined,
    );
    const stopListening = layers.layerAdded.addEventListener(keepOnTop);
    return () => {
      disposed = true;
      stopListening();
      if (layer && !viewer.isDestroyed()) layers.remove(layer, true);
    };
  }, [viewer, show]);

  return null;
}

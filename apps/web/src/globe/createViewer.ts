import {
  Camera,
  Cartographic,
  ImageryLayer,
  Ion,
  Math as CesiumMath,
  Rectangle,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  Terrain,
  TileMapServiceImageryProvider,
  Viewer,
  buildModuleUrl,
  type Cartesian2,
} from "cesium";

export type MapMode = "ion" | "offline";

/** "ion" when a Cesium ion token is configured, otherwise the offline fallback. */
export function getMapMode(): MapMode {
  return import.meta.env.VITE_CESIUM_ION_TOKEN ? "ion" : "offline";
}

/** Neutral starting view over Europe, Africa and Asia. */
Camera.DEFAULT_VIEW_RECTANGLE = Rectangle.fromDegrees(-20, -35, 100, 65);

const SHARED_OPTIONS = {
  animation: false,
  timeline: false,
  baseLayerPicker: false,
  fullscreenButton: false,
  homeButton: true,
  infoBox: false,
  selectionIndicator: false,
  navigationHelpButton: false,
  sceneModePicker: true,
} as const;

/**
 * Create the Cesium globe.
 * - With a token: Cesium World Terrain + default ion imagery + place search.
 * - Without: bundled Natural Earth imagery, flat terrain, no network map requests.
 */
export function createViewer(container: HTMLElement): Viewer {
  const token = import.meta.env.VITE_CESIUM_ION_TOKEN;
  let viewer: Viewer;

  if (token) {
    Ion.defaultAccessToken = token;
    viewer = new Viewer(container, { ...SHARED_OPTIONS, geocoder: true, terrain: Terrain.fromWorldTerrain() });
  } else {
    viewer = new Viewer(container, {
      ...SHARED_OPTIONS,
      geocoder: false,
      baseLayer: ImageryLayer.fromProviderAsync(TileMapServiceImageryProvider.fromUrl(buildModuleUrl("Assets/Textures/NaturalEarthII"))),
    });
  }

  viewer.scene.globe.depthTestAgainstTerrain = true;
  viewer.scene.debugShowFramesPerSecond = import.meta.env.DEV;
  return viewer;
}

/** Lon/lat on the globe under a screen position (terrain first, then the ellipsoid), or null when off the globe. */
export function pickLonLat(viewer: Viewer, screenPosition: Cartesian2): { lon: number; lat: number } | null {
  const { scene, camera } = viewer;
  const ray = camera.getPickRay(screenPosition);
  const hit = (ray && scene.globe.pick(ray, scene)) ?? camera.pickEllipsoid(screenPosition, scene.globe.ellipsoid);
  if (!hit) return null;
  const c = Cartographic.fromCartesian(hit);
  return { lon: CesiumMath.toDegrees(c.longitude), lat: CesiumMath.toDegrees(c.latitude) };
}

/** Report the lon/lat under the mouse (null when off the globe). Returns a cleanup function. */
export function trackCursor(viewer: Viewer, onMove: (p: { lon: number; lat: number } | null) => void): () => void {
  const handler = new ScreenSpaceEventHandler(viewer.scene.canvas);
  handler.setInputAction((movement: { endPosition: Cartesian2 }) => {
    onMove(pickLonLat(viewer, movement.endPosition));
  }, ScreenSpaceEventType.MOUSE_MOVE);
  return () => handler.destroy();
}

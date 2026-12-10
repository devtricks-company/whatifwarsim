import {
  ArcGisMapServerImageryProvider,
  Camera,
  Cartographic,
  Credit,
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

export type MapMode = "ion" | "flat";

/** "ion" (3D world terrain) when a Cesium ion token is configured, otherwise "flat" terrain. */
export function getMapMode(): MapMode {
  return import.meta.env.VITE_CESIUM_ION_TOKEN ? "ion" : "flat";
}

/** Esri World Imagery: free global satellite imagery, no key needed. */
const SATELLITE_URL = "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer";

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
 * - Imagery: Esri World Imagery (satellite) over the bundled low-resolution Natural Earth map,
 *   which still shows if the satellite tiles cannot be loaded (offline, blocked).
 * - With a Cesium ion token: Cesium World Terrain + place search. Without: flat terrain.
 */
export function createViewer(container: HTMLElement): Viewer {
  const token = import.meta.env.VITE_CESIUM_ION_TOKEN;
  if (token) Ion.defaultAccessToken = token;

  const viewer = new Viewer(container, {
    ...SHARED_OPTIONS,
    geocoder: Boolean(token),
    ...(token ? { terrain: Terrain.fromWorldTerrain() } : {}),
    baseLayer: ImageryLayer.fromProviderAsync(TileMapServiceImageryProvider.fromUrl(buildModuleUrl("Assets/Textures/NaturalEarthII"))),
  });

  // enablePickFeatures off: otherwise every click on the globe sends an "identify" request to Esri.
  viewer.imageryLayers.add(ImageryLayer.fromProviderAsync(ArcGisMapServerImageryProvider.fromUrl(SATELLITE_URL, { enablePickFeatures: false })));
  // The provider credits the imagery sources; Esri also asks for this line.
  viewer.creditDisplay.addStaticCredit(new Credit("Powered by Esri"));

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

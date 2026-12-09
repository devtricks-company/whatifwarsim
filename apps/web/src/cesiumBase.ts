// Tells Cesium where its static assets (Workers, Assets, Widgets, ThirdParty) are served.
// vite.config.ts copies them to `<base>/cesium/`. Imported first in main.tsx.
(window as unknown as { CESIUM_BASE_URL: string }).CESIUM_BASE_URL = `${import.meta.env.BASE_URL}cesium/`;

export {};

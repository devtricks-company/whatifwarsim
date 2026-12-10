import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";

// Cesium loads its Workers, Assets, Widgets and ThirdParty files at runtime from
// CESIUM_BASE_URL (set in src/cesiumBase.ts). Serve them at /cesium/ in dev and
// copy them to dist/cesium/ in production builds.
const CESIUM_BUILD = "node_modules/cesium/Build/Cesium";

export default defineConfig({
  plugins: [
    react(),
    viteStaticCopy({
      targets: [
        {
          src: `${CESIUM_BUILD}/{Workers,ThirdParty,Assets,Widgets}/**/*`,
          dest: "cesium",
          // Strip "node_modules/cesium/Build/Cesium" so files land at cesium/Workers/…
          rename: { stripBase: 4 },
        },
      ],
    }),
  ],
  // Module workers (sim.worker.ts, bake.worker.ts) are built as ES modules.
  worker: {
    format: "es",
  },
  server: {
    port: 5173,
    strictPort: true,
  },
  build: {
    // Cesium is large by nature; don't warn about it on every build.
    chunkSizeWarningLimit: 6000,
  },
});

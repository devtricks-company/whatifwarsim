import { defineConfig } from "vitest/config";

// Unit tests for the app's pure logic. Kept separate from vite.config.ts so the
// Cesium static-copy and React plugins are not loaded for tests.
export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
  },
});

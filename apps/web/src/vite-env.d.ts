/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Cesium ion access token. Empty → offline fallback imagery and flat terrain. */
  readonly VITE_CESIUM_ION_TOKEN?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

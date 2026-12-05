/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** The Instance's Neon Auth URL, baked in at build time. */
  readonly VITE_NEON_AUTH_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

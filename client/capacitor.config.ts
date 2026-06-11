import type { CapacitorConfig } from "@capacitor/cli";

/**
 * One codebase, three targets: the iOS/Android shells package the exact same
 * `dist` bundle the web serves. App builds MUST be made with `npm run build:app`
 * (vite mode "app") so VITE_SERVER_URL is baked in — inside a shell there is no
 * same-origin server to fall back to.
 */
const config: CapacitorConfig = {
  appId: "com.russianroulette.game",
  appName: "Russian Roulette",
  webDir: "dist",
};

export default config;

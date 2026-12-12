import { defineConfig } from "@playwright/test";

// Only for `npm run icons`: renders icons/icon.svg to PNGs.
export default defineConfig({ testDir: "scripts", testMatch: "icons.spec.js", reporter: "list", use: { channel: "chromium" } });

import { defineConfig } from "@playwright/test";

// Only for `npm run screenshots`: regenerates docs/screenshots/ for the README.
export default defineConfig({
  testDir: "scripts",
  testMatch: "screenshots.spec.js",
  timeout: 30_000,
  reporter: "list",
});

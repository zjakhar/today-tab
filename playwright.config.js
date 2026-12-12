import { defineConfig } from "@playwright/test";

// End-to-end tests: load the unpacked extension into Playwright's Chromium and drive the real
// new-tab page. Unit tests for the pure logic live in test/ and run with `npm test`.
export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    trace: "retain-on-failure",
  },
});

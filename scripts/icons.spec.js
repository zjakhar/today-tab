// Renders icons/icon.svg to the PNG sizes Chrome and the Web Store need. Run with `npm run icons`.
import { test } from "@playwright/test";
import { readFileSync } from "node:fs";

const svg = readFileSync("icons/icon.svg", "utf8");

for (const size of [16, 32, 48, 128]) {
  test(`icon ${size}`, async ({ page }) => {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`);
    await page.screenshot({ path: `icons/icon${size}.png`, omitBackground: true });
  });
}

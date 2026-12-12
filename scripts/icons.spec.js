// Renders icons/icon.svg to the PNG sizes Chrome and the Web Store need. Run with `npm run icons`.
import { test } from "@playwright/test";
import { readFileSync } from "node:fs";

const svg = readFileSync("icons/icon.svg", "utf8");

// Two drawings: icon.svg (two stones, with Chrome's 16 px padding) for the 128 px store icon, and
// icon-small.svg (one chunky stone, lighter green with a light edge, full canvas) for the toolbar
// sizes, so the icon stays readable at 16 px and on dark toolbars.
const small = readFileSync("icons/icon-small.svg", "utf8");

for (const size of [16, 32, 48, 128]) {
  test(`icon ${size}`, async ({ page }) => {
    await page.setViewportSize({ width: size, height: size });
    const art = size < 128 ? small : svg;
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${art}`);
    await page.screenshot({ path: `icons/icon${size}.png`, omitBackground: true });
  });
}

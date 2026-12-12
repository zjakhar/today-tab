// Renders icons/icon.svg to the PNG sizes Chrome and the Web Store need. Run with `npm run icons`.
import { test } from "@playwright/test";
import { readFileSync } from "node:fs";

const svg = readFileSync("icons/icon.svg", "utf8");

// Chrome's 16 px padding rule is for the 128 px store icon. The toolbar sizes are cropped close to
// the artwork, so it fills the square instead of shrinking to a few pixels.
const CROPPED = svg.replace(/viewBox="[^"]*"/, 'viewBox="10 14 108 100"').replace(/ width="128" height="128"/, "");

for (const size of [16, 32, 48, 128]) {
  test(`icon ${size}`, async ({ page }) => {
    await page.setViewportSize({ width: size, height: size });
    const art = size < 128 ? CROPPED : svg;
    await page.setContent(`<style>html,body{margin:0;background:transparent}svg{display:block;width:${size}px;height:${size}px}</style>${art}`);
    await page.screenshot({ path: `icons/icon${size}.png`, omitBackground: true });
  });
}

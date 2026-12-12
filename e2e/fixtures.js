// Shared setup for the end-to-end tests.
//
// Extension-specific parts:
// - Extensions only load into a *persistent* context, and only with Playwright's bundled
//   Chromium (channel "chromium"); branded Chrome ignores --load-extension.
// - Extension pages live at chrome-extension://<id>/. Our ID is fixed by the "key" in
//   manifest.json, so we don't need a background service worker just to discover it.
// - Each test gets a fresh, empty profile, so chrome.storage starts clean every time.

import { test as base, chromium, expect } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const EXTENSION_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const EXTENSION_ID = "pmmgcjljfemnhpkjhfankdmeckbbmlck";
export const NEWTAB_URL = `chrome-extension://${EXTENSION_ID}/newtab.html`;

// Every test runs at 9:00 AM on Saturday 12 Dec 2026, New York time (UTC-5 in December),
// so dates, "events that already ended" and streaks are deterministic on any machine.
export const TIMEZONE = "America/New_York";
export const TODAY = "2026-12-12";
export const at = (hhmm, date = TODAY) => new Date(`${date}T${hhmm}:00-05:00`);
export const NOW = at("09:00");

export const test = base.extend({
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext("", {
      channel: "chromium",
      timezoneId: TIMEZONE,
      locale: "en-US",
      args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
    });
    await context.clock.install({ time: NOW });
    await use(context);
    await context.close();
  },
  page: async ({ context }, use) => {
    await use(context.pages()[0] ?? (await context.newPage()));
  },
});

export { expect };

/**
 * Open the new-tab page. With `storage`, write those chrome.storage.local keys first and reload,
 * so the page starts from that data (e.g. a saved state or a calendar cache).
 */
export async function openNewTab(page, storage) {
  await page.goto(NEWTAB_URL);
  if (storage) {
    // On load the page saves its starting state (asynchronously). Wait for that first save, or
    // it can land after ours and overwrite the seeded data.
    await expect
      .poll(() => page.evaluate(async () => Boolean((await chrome.storage.local.get("todayTab")).todayTab)))
      .toBe(true);
    await page.evaluate((data) => chrome.storage.local.set(data), storage);
    await page.reload();
  }
  await expect(page.locator("#date")).not.toBeEmpty();
}

/** A saved task state in the shape logic.js stores. */
export function savedState({ tasks = [], completedDays = [], date = TODAY } = {}) {
  return {
    todayTab: {
      version: 1,
      day: {
        date,
        tasks: tasks.map((t, i) =>
          typeof t === "string" ? { id: `t${i}`, text: t, done: false } : { id: `t${i}`, done: false, ...t }
        ),
      },
      completedDays,
    },
  };
}

export async function addTask(page, text) {
  const input = page.locator(".task.add input");
  await input.fill(text);
  await input.press("Enter");
}

/** Texts of all tasks, Top 3 first then "Also today", in on-screen order. */
export function taskTexts(page) {
  return page.locator(".task[data-id] .task-text").evaluateAll((inputs) => inputs.map((i) => i.value));
}

/**
 * The card for the task with this text. Inputs set by script have no value *attribute*, so CSS
 * [value=...] won't match; find the position by reading values instead.
 */
export async function taskRow(page, text) {
  const index = (await taskTexts(page)).indexOf(text);
  if (index === -1) throw new Error(`No task "${text}"`);
  return page.locator(".task[data-id]").nth(index);
}

/**
 * Drag a task card with a real mouse: press on its text, move in steps (the page waits for a
 * 5px vertical move before it treats the press as a drag), release just inside the top edge of
 * the target card, so the dragged task lands above it.
 */
export async function dragTask(page, fromText, { above }) {
  const from = await (await taskRow(page, fromText)).locator(".task-text").boundingBox();
  const target = await (await taskRow(page, above)).boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + 2, { steps: 12 });
  await page.mouse.up();
}

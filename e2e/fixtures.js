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
import { STATE_VERSION } from "../src/logic.js";
export { STATE_VERSION };

export const EXTENSION_PATH = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const EXTENSION_ID = "pmmgcjljfemnhpkjhfankdmeckbbmlck";
export const NEWTAB_URL = `chrome-extension://${EXTENSION_ID}/newtab.html`;
export const HERO_URL = `chrome-extension://${EXTENSION_ID}/hero.html`;

// Every test runs at 9:00 AM on Saturday 12 Dec 2026, New York time (UTC-5 in December),
// so dates, "events that already ended" and streaks are deterministic on any machine.
export const TIMEZONE = "America/New_York";
export const TODAY = "2026-12-12";
export const at = (hhmm, date = TODAY) => new Date(`${date}T${hhmm}:00-05:00`);
export const NOW = at("09:00");

/** A fresh Chromium profile with the extension (or a copy of it) loaded and the clock fixed at NOW. */
export async function launchWithExtension({ extensionPath = EXTENSION_PATH, ...options } = {}) {
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    timezoneId: TIMEZONE,
    locale: "en-US",
    args: [`--disable-extensions-except=${extensionPath}`, `--load-extension=${extensionPath}`],
    ...options,
  });
  await context.clock.install({ time: NOW });
  return context;
}

export const test = base.extend({
  context: async ({}, use) => {
    const context = await launchWithExtension();
    await use(context);
    await context.close();
  },
  page: async ({ context }, use) => {
    await use(context.pages()[0] ?? (await context.newPage()));
  },
});

export { expect };

// Task state lives in chrome.storage.sync; everything else (calendar cache, Outlook tokens) in local.
const isSyncKey = (k) => ["todayTab", "todayTabHistory", "todayTabTrophies"].includes(k) || k.startsWith("todayTabP:");

/** Read a chrome.storage area from the page, e.g. to check where something was saved. */
export const readStorage = (page, area) => page.evaluate((a) => chrome.storage[a].get(null), area);

/**
 * Open the new-tab page. With `storage`, write those keys first (task-state keys to sync, the rest
 * to local) and reload, so the page starts from that data.
 */
export async function openNewTab(page, storage) {
  await page.goto(NEWTAB_URL);
  if (storage) {
    // On load the page saves its starting state (batched, so a moment later). Wait for that first
    // save, or it can land after ours and overwrite the seeded data.
    await expect.poll(async () => Boolean((await readStorage(page, "sync")).todayTab)).toBe(true);
    const sync = Object.fromEntries(Object.entries(storage).filter(([k]) => isSyncKey(k)));
    const local = Object.fromEntries(Object.entries(storage).filter(([k]) => !isSyncKey(k)));
    await page.evaluate(
      ([s, l]) => Promise.all([chrome.storage.sync.set(s), chrome.storage.local.set(l)]),
      [sync, local]
    );
    await page.reload();
  }
  await expect(page.locator("#date")).not.toBeEmpty();
}

/** A project as stored: steps given as strings or partial objects ({ text, done, priority }). */
export function project({ id, name, steps = [], category = null, bossType = "golem", touchedOn, createdOn }, date = TODAY) {
  return {
    id, name, bossType, category,
    createdOn: createdOn ?? date,
    touchedOn: touchedOn ?? date,
    steps: steps.map((st, i) => ({ id: `s${i}`, done: false, priority: 4, ...(typeof st === "string" ? { text: st } : st) })),
  };
}

/** A saved task state (current version), as the two sync items storage.js writes. */
export function savedState({ tasks = [], completedDays = [], date = TODAY, version = STATE_VERSION, game, hero = null, projects = [], trophies = [], skin, pet = null, monsters = null } = {}) {
  const defaults = (i) => ({ id: `t${i}`, done: false, priority: 4, category: null });
  // v5 stores each project as its own item, and trophies in their own item.
  const v5 = version >= 5 && {
    todayTabTrophies: { trophies },
    ...Object.fromEntries(projects.map((p) => [`todayTabP:${p.id}`, project(p, date)])),
  };
  return {
    ...v5,
    todayTab: {
      version,
      day: {
        date,
        tasks: tasks.map((t, i) => (typeof t === "string" ? { ...defaults(i), text: t } : { ...defaults(i), ...t })),
      },
      // Each version is written in its real shape: v3 added "game", v4 "game.tasksDone" and "hero".
      ...(version === 3 && { game: { xp: 0, byCategory: {}, bankedDate: null, ...game } }),
      ...(version === 4 && { game: { xp: 0, byCategory: {}, tasksDone: 0, bankedDate: null, ...game }, hero }),
      ...(version >= 5 && {
        game: { xp: 0, byCategory: {}, tasksDone: 0, bossesDefeated: 0, loot: [], bankedDate: null, ...game },
        hero: hero && { equipped: {}, ...hero },
      }),
      ...(version >= 6 && { skin: skin ?? (hero ? "hero" : "plain"), pet, monsters }),
    },
    todayTabHistory: { completedDays },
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
  const fromRow = await taskRow(page, fromText);
  const targetRow = await taskRow(page, above);
  await expect(fromRow).toBeVisible();
  await expect(targetRow).toBeVisible();
  const from = await fromRow.locator(".task-text").boundingBox();
  const target = await targetRow.boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(target.x + target.width / 2, target.y + 2, { steps: 12 });
  await page.mouse.up();
}

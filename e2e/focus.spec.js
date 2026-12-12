import { test, expect, openNewTab, savedState, readStorage, TODAY } from "./fixtures.js";

const focusRow = (page) => page.locator("#focus");

test.describe("focus timer", () => {
  test("start a session on a task: it counts down, sets an alarm, and can be stopped", async ({ page }) => {
    // Alarms run on real time, not the test's fake clock: line the page up with it, or the alarm
    // would be due already (in real time) and the background worker would finish the session at once.
    await page.clock.setSystemTime(new Date(Date.now() + 60_000));
    await openNewTab(page, savedState({ tasks: ["Write the intro", { text: "Done already", done: true }] }));
    await expect(focusRow(page)).toBeVisible();
    // Only open tasks can be picked.
    await expect(page.locator("#focus-task option")).toHaveText(["Any task", "Write the intro"]);
    await expect(page.locator("#focus-minutes")).toHaveValue("25");
    await expect(page.locator("#focus-count")).toHaveText("+15 XP a session");

    await page.locator("#focus-task").selectOption({ label: "Write the intro" });
    await page.getByRole("button", { name: "Start" }).click();
    await expect(page.locator("#focus-label")).toHaveText("Focusing on Write the intro");
    await expect(page.getByRole("timer")).toHaveText("25:00");
    await page.clock.runFor(61_000);
    await expect(page.getByRole("timer")).toHaveText("23:59");

    const local = await readStorage(page, "local");
    expect(local.focus).toMatchObject({ text: "Write the intro", minutes: 25 });
    expect(await page.evaluate(() => chrome.alarms.get("focus"))).toMatchObject({ name: "focus", scheduledTime: local.focus.endsAt });

    // Another tab shows the same running session.
    const other = await page.context().newPage();
    await openNewTab(other);
    await expect(other.locator("#focus-label")).toHaveText("Focusing on Write the intro");

    await page.getByRole("button", { name: "Stop" }).click();
    await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
    await expect(other.getByRole("button", { name: "Start" })).toBeVisible();
    expect(await page.evaluate(() => chrome.alarms.get("focus"))).toBeUndefined();
    expect((await readStorage(page, "local")).focus).toBeNull();
  });

  test("a finished session gives bonus XP once, and only on the day it ended", async ({ page }) => {
    await openNewTab(page, {
      ...savedState({}),
      focusDone: [
        { id: "f1", date: TODAY, text: "Write", minutes: 25 },
        { id: "f0", date: "2026-12-11", text: "Yesterday", minutes: 25 },
      ],
    });
    await expect(page.locator("#xp-text")).toHaveText("15 / 100 XP");
    await expect(page.locator("#focus-count")).toHaveText("1 today · +15 XP");
    await page.reload();
    await expect(page.locator("#xp-text")).toHaveText("15 / 100 XP");

    // The service worker finishing another one while the tab is open: credited right away.
    await page.evaluate(async (today) => {
      const { focusDone } = await chrome.storage.local.get("focusDone");
      await chrome.storage.local.set({ focusDone: [...focusDone, { id: "f2", date: today, text: "", minutes: 15 }] });
    }, TODAY);
    await expect(page.locator("#xp-gain")).toHaveText("+15 XP · Focus session done");
    await expect(page.locator("#xp-text")).toHaveText("30 / 100 XP");
    await expect.poll(async () => (await readStorage(page, "sync")).todayTab.day.focusSessions).toEqual(["f1", "f2"]);
  });

  test("a session past its end when a tab opens (alarm missed) still counts", async ({ page }) => {
    const now = Date.parse(`${TODAY}T09:00:00-05:00`);
    await openNewTab(page, { ...savedState({}), focus: { id: "late1", taskId: null, text: "", minutes: 25, endsAt: now - 60_000 } });
    await expect(page.locator("#xp-text")).toHaveText("15 / 100 XP");
    await expect(page.getByRole("button", { name: "Start" })).toBeVisible();
  });

  test("the background worker finishes a session when its alarm fires", async ({ context, page }) => {
    await openNewTab(page);
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    // Real time in the worker: set a session that ends now and an alarm a moment later.
    await worker.evaluate(async () => {
      const endsAt = Date.now();
      await chrome.storage.local.set({ focus: { id: "sw1", taskId: null, text: "Deep work", minutes: 1, endsAt } });
      await chrome.alarms.create("focus", { when: Date.now() + 200 });
    });
    await expect.poll(async () => (await readStorage(page, "local")).focusDone?.map((e) => e.id), { timeout: 15_000 }).toEqual(["sw1"]);
    expect((await readStorage(page, "local")).focus).toBeNull();
  });
});

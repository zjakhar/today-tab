import { test, expect, openNewTab, addTask, taskTexts, taskRow, readStorage, NEWTAB_URL, TODAY } from "./fixtures.js";

test.describe("storage", () => {
  test("tasks are saved to chrome.storage.sync, split into items", async ({ page }) => {
    await openNewTab(page);
    await addTask(page, "Synced task");
    await (await taskRow(page, "Synced task")).getByRole("checkbox").check();

    await expect
      .poll(async () => (await readStorage(page, "sync")).todayTab?.day?.tasks?.[0])
      .toMatchObject({ text: "Synced task", done: true });
    const sync = await readStorage(page, "sync");
    expect(Object.keys(sync).sort()).toEqual(["todayTab", "todayTabHistory", "todayTabTrophies"]);
    expect(sync.todayTabHistory).toEqual({ completedDays: [] });
    expect((await readStorage(page, "local")).todayTab).toBeUndefined();
  });

  test("a change made right before the tab closes is still saved", async ({ page, context }) => {
    await openNewTab(page);
    await addTask(page, "Last second");
    await page.close(); // well inside the 300 ms batching window: pagehide must write it

    const next = await context.newPage();
    await next.goto(NEWTAB_URL);
    await expect.poll(() => taskTexts(next)).toEqual(["Last second"]);
  });

  test("a change in one tab shows up in another", async ({ page, context }) => {
    await openNewTab(page);
    const other = await context.newPage();
    await other.goto(NEWTAB_URL);

    await addTask(page, "From tab one");
    await expect.poll(() => taskTexts(other)).toEqual(["From tab one"]);
  });

  test("v1.x data in storage.local moves to sync on first load", async ({ page }) => {
    await openNewTab(page);
    // Let the page's own first (batched) save land, or the reload's pagehide would write it
    // after we clear sync below.
    await expect.poll(async () => Boolean((await readStorage(page, "sync")).todayTab)).toBe(true);
    // Recreate an install from before sync: nothing in sync, the old single item in local.
    await page.evaluate(
      (today) =>
        Promise.all([
          chrome.storage.sync.clear(),
          chrome.storage.local.set({
            todayTab: {
              version: 1,
              day: { date: today, tasks: [{ id: "x", text: "Old task", done: false }] },
              completedDays: ["2026-12-11"],
            },
          }),
        ]),
      TODAY
    );
    await page.reload();

    await expect.poll(() => taskTexts(page)).toEqual(["Old task"]);
    await expect(page.locator("#streak")).toHaveText("1-day streak");
    const sync = await readStorage(page, "sync");
    expect(sync.todayTab.day.tasks[0].text).toBe("Old task");
    expect(sync.todayTabHistory).toEqual({ completedDays: ["2026-12-11"] });
    expect((await readStorage(page, "local")).todayTab).toBeUndefined();
  });
});

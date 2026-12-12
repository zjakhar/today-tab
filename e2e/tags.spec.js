import { test, expect, STATE_VERSION, openNewTab, savedState, addTask, taskTexts, taskRow, readStorage, TODAY } from "./fixtures.js";

const pills = async (page, text) => (await taskRow(page, text)).locator(".pill");

test.describe("priority and category", () => {
  test("typing p1 and #gym sets them and leaves clean text", async ({ page }) => {
    await openNewTab(page);
    await addTask(page, "Run 5k p1 #gym");

    await expect.poll(() => taskTexts(page)).toEqual(["Run 5k"]);
    await expect(await pills(page, "Run 5k")).toHaveText(["P1", "Fitness"]);
    await expect((await taskRow(page, "Run 5k")).locator(".pill.priority-1")).toBeVisible();
  });

  test("the menu sets priority and category, stays open while picking, and saves", async ({ page }) => {
    await openNewTab(page, savedState({ tasks: ["Write essay"] }));
    const row = await taskRow(page, "Write essay");
    await expect(row.locator(".pill")).toHaveCount(0);

    await row.locator(".task-tags").click();
    const menu = page.locator(".task-menu");
    await expect(menu).toBeVisible();

    await menu.getByRole("button", { name: "P2" }).click();
    await expect(menu.getByRole("button", { name: "P2" })).toHaveAttribute("aria-pressed", "true");
    await menu.getByRole("button", { name: "Learning" }).click();
    await expect(menu).toBeVisible(); // still open for the next pick
    await expect(await pills(page, "Write essay")).toHaveText(["P2", "Learning"]);

    await page.keyboard.press("Escape");
    await expect(menu).toBeHidden();
    await expect((await taskRow(page, "Write essay")).locator(".task-tags")).toBeFocused();

    await page.reload();
    await expect(await pills(page, "Write essay")).toHaveText(["P2", "Learning"]);
    const saved = (await readStorage(page, "sync")).todayTab.day.tasks[0];
    expect(saved).toMatchObject({ priority: 2, category: "learning" });
  });

  test("choosing None clears them, and a click outside closes the menu", async ({ page }) => {
    await openNewTab(page, savedState({ tasks: [{ text: "Pay rent", priority: 1, category: "planning" }] }));
    await (await taskRow(page, "Pay rent")).locator(".task-tags").click();
    const menu = page.locator(".task-menu");

    await menu.locator('[data-value="p:4"]').click();
    await menu.locator('[data-value="c:null"]').click();
    await expect(await pills(page, "Pay rent")).toHaveCount(0);

    await page.locator("h1").click();
    await expect(menu).toBeHidden();
  });

  test("a shortcut typed while editing a task applies to it", async ({ page }) => {
    await openNewTab(page, savedState({ tasks: ["Stretch"] }));
    const text = (await taskRow(page, "Stretch")).locator(".task-text");
    await text.click();
    await text.fill("Stretch 10 min p3 #health");
    await text.press("Enter");

    await expect.poll(() => taskTexts(page)).toEqual(["Stretch 10 min"]);
    await expect(await pills(page, "Stretch 10 min")).toHaveText(["P3", "Health & home"]);
  });

  test("version 1 data in sync is upgraded to the current version on load", async ({ page }) => {
    await openNewTab(page, savedState({ version: 1, tasks: [{ text: "Old task", priority: undefined, category: undefined }] }));
    await expect.poll(() => taskTexts(page)).toEqual(["Old task"]);
    await expect
      .poll(async () => (await readStorage(page, "sync")).todayTab)
      .toMatchObject({ version: STATE_VERSION, day: { tasks: [{ text: "Old task", priority: 4, category: null }] } });
  });

  test("data from a newer version is never overwritten: the page asks for an update", async ({ page }) => {
    const newer = {
      todayTab: { version: 99, day: { date: TODAY, tasks: [{ id: "x", text: "From the future" }] } },
      todayTabHistory: { completedDays: [] },
    };
    await openNewTab(page, newer);

    await expect(page.locator("#update-notice")).toBeVisible();
    await expect(page.locator("#task-section")).toBeHidden();

    await page.reload(); // pagehide would flush any pending save
    await expect(page.locator("#update-notice")).toBeVisible();
    expect((await readStorage(page, "sync")).todayTab).toEqual(newer.todayTab);
  });
});

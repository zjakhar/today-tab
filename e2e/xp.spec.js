import { test, expect, STATE_VERSION, openNewTab, savedState, taskRow, readStorage, TODAY } from "./fixtures.js";

const level = (page) => page.locator("#level");

test.describe("XP and levels", () => {
  test("a new user starts at level 1 with 0 XP", async ({ page }) => {
    await openNewTab(page);
    await expect(level(page)).toBeVisible();
    await expect(page.locator("#level-number")).toHaveText("1");
    await expect(page.locator("#xp-text")).toHaveText("0 / 100 XP");
  });

  test("checking a task off earns its XP; unchecking takes it back", async ({ page }) => {
    await openNewTab(page, savedState({ tasks: [{ text: "Gym", priority: 1, category: "fitness" }] }));
    const check = (await taskRow(page, "Gym")).getByRole("checkbox");

    await check.check();
    await expect(page.locator("#xp-gain")).toHaveText("+30 XP");
    await expect(page.locator("#xp-text")).toHaveText("30 / 100 XP");
    await expect(page.locator("#xp-bar")).toHaveAttribute("aria-label", "Level 1: 30 of 100 XP to level 2");

    await check.uncheck();
    await expect(page.locator("#xp-text")).toHaveText("0 / 100 XP");
    await check.check();
    await expect(page.locator("#xp-text")).toHaveText("30 / 100 XP"); // not 60
  });

  test("finishing the Top 3 adds the bonus and can level you up", async ({ page }) => {
    await openNewTab(page, savedState({
      tasks: [{ text: "A", done: true }, { text: "B", done: true }, { text: "C", priority: 2 }],
      game: { xp: 60 },
    }));
    await expect(page.locator("#xp-text")).toHaveText("70 / 100 XP"); // 60 banked + 5 + 5

    await (await taskRow(page, "C")).getByRole("checkbox").check();
    // +20 for the task, +25 for the Top 3: 115 total, level 2
    await expect(page.locator("#xp-gain")).toHaveText("+45 XP · Top 3 done · Level 2!");
    await expect(page.locator("#level-number")).toHaveText("2");
    await expect(page.locator("#xp-text")).toHaveText("15 / 283 XP");
  });

  test("yesterday's XP is banked when the day changes", async ({ page }) => {
    await openNewTab(page, savedState({
      date: "2026-12-11",
      tasks: [{ text: "Read", priority: 2, category: "learning", done: true }, "Carry me"],
    }));
    await expect(page.locator("#xp-text")).toHaveText("20 / 100 XP");
    await expect
      .poll(async () => (await readStorage(page, "sync")).todayTab)
      .toMatchObject({
        version: STATE_VERSION,
        day: { date: TODAY, tasks: [{ text: "Carry me" }] },
        game: { xp: 20, byCategory: { learning: 20 }, bankedDate: "2026-12-11" },
      });
  });
});

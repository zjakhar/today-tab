import { test, expect, openNewTab, savedState, taskRow, readStorage, HERO_URL } from "./fixtures.js";

const LOOK = { skin: "#d19f7a", hair: "curly", hairColor: "#5a3825" };
const ash = (titles = [], extra = {}) => ({ name: "Ash", classId: "scholar", look: LOOK, titles, activeTitle: null, ...extra });

test.describe("Hero mode", () => {
  test("without a hero the page is unchanged, apart from a Choose a mode link", async ({ page }) => {
    await openNewTab(page);
    await expect(page.locator("#create-hero")).toHaveText("Choose a mode");
    await expect(page.locator("#hero-badge")).toBeHidden();
  });

  test("create a hero: name, class and look, then see the sheet", async ({ page }) => {
    await openNewTab(page, savedState({ game: { xp: 150, byCategory: { learning: 90 }, tasksDone: 3 } }));
    // Plain mode → Settings → Hero → Create your hero
    await page.getByRole("link", { name: "Choose a mode" }).click();
    await page.getByRole("radio", { name: /^Hero/ }).check();
    await page.getByRole("link", { name: "Create your hero →" }).click();
    await expect(page).toHaveURL(HERO_URL);
    await expect(page.getByRole("heading", { name: "Create your hero" })).toBeVisible();

    // A name is required.
    await page.getByRole("button", { name: "Create hero" }).click();
    await expect(page.locator("#name-error")).toBeVisible();
    await expect(page.getByLabel("Name")).toBeFocused();

    await page.getByLabel("Name").fill("Ash");
    await page.getByRole("radio", { name: /^Scholar/ }).check();
    await page.getByRole("radio", { name: "Curly" }).check();
    await page.getByRole("radio", { name: "Copper" }).check();
    await expect(page.locator("#preview-class")).toHaveText("Ash · Scholar");
    await page.getByRole("button", { name: "Create hero" }).click();

    await expect(page.getByRole("heading", { name: "Ash" })).toBeVisible();
    await expect(page.locator("#hero-subtitle")).toHaveText("Level 2 Scholar");
    // INT: 1 + √(90 ÷ 10) = 4, +2 for Scholar
    await expect(page.locator(".stat", { hasText: "INT" }).locator(".stat-value")).toHaveText("6");
    await expect(page.locator(".stat", { hasText: "STR" }).locator(".stat-value")).toHaveText("1");
    await expect(page.locator(".title.earned")).toHaveText([/First Step/]); // 3 tasks already finished

    await expect
      .poll(async () => (await readStorage(page, "sync")).todayTab.hero)
      .toMatchObject({ name: "Ash", classId: "scholar", look: { hair: "curly", hairColor: "#a0642f" }, titles: ["first-step"] });

    // Back on the new tab: the hero's badge replaces the link.
    await page.getByRole("link", { name: "← Back to today" }).click();
    await expect(page.locator("#hero-badge")).toHaveText("Ash");
    await expect(page.locator("#hero-badge svg")).toBeVisible();
    await expect(page.locator("#create-hero")).toBeHidden();
  });

  test("checking off a task shows LitRPG system messages", async ({ page }) => {
    await openNewTab(page, savedState({
      tasks: [{ text: "Read chapter", priority: 1, category: "learning" }],
      game: { xp: 80, byCategory: { learning: 80 }, tasksDone: 0 },
      hero: ash(),
    }));
    await (await taskRow(page, "Read chapter")).getByRole("checkbox").check();

    // 80 → 110 XP (level 2); learning 80 → 110 (INT 3 → 4); first task ever.
    await expect(page.locator(".system-msg")).toHaveText([
      /^\[.+ defeated\]$/, // a random weak "encounter" for a plain task
      "[+30 XP]",
      "[Level Up! You are now Level 2]",
      "[INT +1]",
      "[Title unlocked: First Step]",
    ]);
    await expect(page.locator("#xp-gain")).toBeEmpty(); // the plain "+30 XP" note isn't used with a hero
    await expect.poll(async () => (await readStorage(page, "sync")).todayTab.hero.titles).toEqual(["first-step"]);

    // Unchecking is quiet, and the title stays.
    await (await taskRow(page, "Read chapter")).getByRole("checkbox").uncheck();
    await expect(page.locator(".system-msg")).toHaveCount(5);
    await page.reload();
    await expect.poll(async () => (await readStorage(page, "sync")).todayTab.hero.titles).toEqual(["first-step"]);
  });

  test("edit the hero and pick a title to show; earned titles are kept", async ({ page }) => {
    await openNewTab(page, savedState({ game: { tasksDone: 5 }, hero: ash(["first-step"]) }));
    await page.goto(HERO_URL);

    await page.getByLabel("Title shown").selectOption({ label: "First Step" });
    await expect(page.locator("#hero-subtitle")).toHaveText("Level 1 Scholar · First Step");

    await page.getByRole("button", { name: "Edit hero" }).click();
    await expect(page.getByLabel("Name")).toHaveValue("Ash");
    await expect(page.getByRole("radio", { name: "Curly" })).toBeChecked();
    await page.getByLabel("Name").fill("Ashley");
    await page.getByRole("radio", { name: /^Warrior/ }).check();
    await page.getByRole("button", { name: "Save changes" }).click();

    await expect(page.getByRole("heading", { name: "Ashley" })).toBeVisible();
    await expect(page.locator("#hero-subtitle")).toHaveText("Level 1 Warrior · First Step");
    await expect(page.locator(".stat", { hasText: "STR" }).locator(".stat-value")).toHaveText("3");
    await page.reload();
    await expect(page.locator("#hero-subtitle")).toHaveText("Level 1 Warrior · First Step");
  });

  test("Cancel leaves the hero unchanged", async ({ page }) => {
    await openNewTab(page, savedState({ hero: ash() }));
    await page.goto(HERO_URL);
    await page.getByRole("button", { name: "Edit hero" }).click();
    await page.getByLabel("Name").fill("Someone else");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(page.getByRole("heading", { name: "Ash" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Edit hero" })).toBeFocused();
  });
});

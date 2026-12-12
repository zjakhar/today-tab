import { test, expect, STATE_VERSION, openNewTab, savedState, taskRow, taskTexts, readStorage, launchWithExtension, NEWTAB_URL, TODAY, EXTENSION_ID } from "./fixtures.js";

const PROJECTS_URL = `chrome-extension://${EXTENSION_ID}/projects.html`;
const boss = (page, name) => page.locator(".boss", { has: page.getByRole("heading", { name }) });
const LOOK = { skin: "#d19f7a", hair: "bun", hairColor: "#2b2220" };

test.describe("projects as bosses", () => {
  test("add a project and steps; HP is the steps' total damage", async ({ page }) => {
    await openNewTab(page);
    await page.getByRole("link", { name: "Projects" }).click();
    await expect(page).toHaveURL(PROJECTS_URL);
    await expect(page.locator("#no-projects")).toBeVisible();

    await page.getByLabel("New project").fill("Launch my portfolio #learning");
    await page.getByRole("button", { name: "Add project" }).click(); // plain mode: no bosses
    const card = boss(page, "Launch my portfolio");
    await expect(card).toBeVisible();
    await expect(card.getByLabel("Category for Launch my portfolio")).toHaveValue("learning");

    const stepInput = card.getByLabel("New step for Launch my portfolio");
    await expect(stepInput).toBeFocused(); // ready for the first step
    await stepInput.fill("Write the about page p1");
    await stepInput.press("Enter");
    await stepInput.fill("Pick a domain");
    await stepInput.press("Enter");

    await expect(card.locator(".step-text")).toHaveText(["Write the about page", "Pick a domain"]);
    await expect(card.locator(".hp-text")).toHaveText("0 of 2 steps");
    await expect(card.locator(".boss-art")).toHaveCount(0);

    await page.reload();
    await expect(boss(page, "Launch my portfolio").locator(".hp-text")).toHaveText("0 of 2 steps");
    const sync = await readStorage(page, "sync");
    const items = Object.keys(sync).filter((k) => k.startsWith("todayTabP:"));
    expect(items).toHaveLength(1);
    expect(sync[items[0]]).toMatchObject({ name: "Launch my portfolio", category: "learning" });
  });

  test("checking steps deals damage; the last one defeats the boss for XP and loot", async ({ page }) => {
    await openNewTab(page, savedState({
      projects: [{ id: "site", name: "Launch site", category: "learning", steps: [{ text: "Write copy", priority: 2 }, "Buy domain"] }],
      hero: { name: "Ash", classId: "bard", look: LOOK, titles: [], activeTitle: null },
    }));
    await page.goto(PROJECTS_URL);
    const card = boss(page, "Launch site");

    await card.getByRole("checkbox", { name: /Write copy/ }).check();
    await expect(card.locator(".hp-text")).toHaveText("5 / 25");
    await expect(page.locator(".system-hit")).toHaveText("[Launch site takes 20 damage · HP 5/25]");

    // The final blow removes the card, so click (check() would wait to see the box checked).
    await card.getByRole("checkbox", { name: /Buy domain/ }).click();
    await expect(page.locator(".system-defeat")).toHaveText("[Boss defeated: Launch site · +75 XP]");
    await expect(page.locator(".system-loot")).toHaveText(/^\[Loot: .+\]$/);
    await expect(page.locator(".system-title")).toHaveText(["[Title unlocked: Giant Slayer]"]);
    await expect(card).toHaveCount(0);
    await expect(page.locator(".trophy")).toHaveCount(1);
    await expect(page.locator(".trophy strong")).toHaveText("Launch site");

    await expect.poll(async () => (await readStorage(page, "sync")).todayTab.game).toMatchObject({
      xp: 75, byCategory: { learning: 75 }, bossesDefeated: 1,
    });
    const sync = await readStorage(page, "sync");
    expect(Object.keys(sync).some((k) => k.startsWith("todayTabP:"))).toBe(false); // the project's item is gone
    expect(sync.todayTabTrophies.trophies).toHaveLength(1);
  });

  test("+ Today puts a step on today's list; checking it there hits the boss", async ({ page }) => {
    await openNewTab(page, savedState({
      projects: [{ id: "taxes", name: "Do taxes", category: "planning", steps: [{ text: "Gather receipts", priority: 1 }, "File"] }],
    }));
    await page.goto(PROJECTS_URL);
    const card = boss(page, "Do taxes");
    await card.getByRole("button", { name: 'Add "Gather receipts" to today\'s list' }).click();
    await expect(card.getByRole("button", { name: '"Gather receipts" is on today\'s list' })).toBeDisabled();

    await page.goto(NEWTAB_URL);
    await expect.poll(() => taskTexts(page)).toEqual(["Gather receipts"]);
    const row = await taskRow(page, "Gather receipts");
    await expect(row.locator(".step-mark")).toBeVisible();
    await expect(row.locator(".pill")).toHaveText(["P1", "Money & planning"]);

    // Plain mode: the new tab lists it under Projects, with ordinary progress.
    await expect(page.locator("#bosses-heading")).toHaveText("Projects");
    await expect(page.locator(".boss-line .hp-text")).toHaveText("0/2 steps");
    await row.getByRole("checkbox").check();
    await expect(page.locator(".system-hit")).toHaveText("[Do taxes: 1 of 2 steps done]");
    await expect(page.locator(".boss-line .hp-text")).toHaveText("1/2 steps");
    await expect(page.locator("#xp-text")).toHaveText("30 / 100 XP"); // task XP as well

    await page.goto(PROJECTS_URL);
    await expect(boss(page, "Do taxes").getByRole("checkbox", { name: /Gather receipts/ })).toBeChecked();
  });

  test("a project untouched for 3 days gets a nudge (restless, in Hero mode)", async ({ page }) => {
    await openNewTab(page, savedState({
      projects: [{ id: "garage", name: "Clean garage", touchedOn: "2026-12-08", createdOn: "2026-12-01", steps: ["Sort boxes"] }],
    }));
    await expect(page.locator(".boss-line.raging .hp-text")).toHaveText("0/1 steps · untouched 4d");
    await page.goto(PROJECTS_URL);
    await expect(boss(page, "Clean garage").locator(".rage-note")).toHaveText(/untouched for 4 days/i);
  });

  test("deleting a project asks first, and keeps its steps on today as plain tasks", async ({ page }) => {
    await openNewTab(page, savedState({
      tasks: [{ text: "Sort boxes", stepRef: "garage:s0" }],
      projects: [{ id: "garage", name: "Clean garage", steps: ["Sort boxes"] }],
    }));
    await page.goto(PROJECTS_URL);
    page.once("dialog", (d) => d.dismiss());
    await boss(page, "Clean garage").getByRole("button", { name: 'Delete project "Clean garage"' }).click();
    await expect(boss(page, "Clean garage")).toBeVisible();

    page.once("dialog", (d) => d.accept());
    await boss(page, "Clean garage").getByRole("button", { name: 'Delete project "Clean garage"' }).click();
    await expect(page.locator("#no-projects")).toBeVisible();

    await page.goto(NEWTAB_URL);
    await expect.poll(() => taskTexts(page)).toEqual(["Sort boxes"]);
    await expect((await taskRow(page, "Sort boxes")).locator(".step-mark")).toHaveCount(0);
    await expect(page.locator("#boss-fights")).toBeHidden();
  });

  test("loot can be worn on the character sheet", async ({ page }) => {
    await openNewTab(page, savedState({
      game: { loot: ["gilded-crown"], bossesDefeated: 1 },
      hero: { name: "Ash", classId: "bard", look: LOOK, titles: [], activeTitle: null },
    }));
    await page.goto(`chrome-extension://${EXTENSION_ID}/hero.html`);
    await expect(page.locator("#loot-count")).toHaveText("1 of 8");
    await page.getByRole("button", { name: "Wear Gilded Crown" }).click();
    await expect(page.getByRole("button", { name: "Take off Gilded Crown" })).toBeFocused();
    await expect.poll(async () => (await readStorage(page, "sync")).todayTab.hero.equipped).toEqual({ head: "gilded-crown" });
  });

  test("v4 data upgrades with no projects", async ({ page }) => {
    await openNewTab(page, savedState({ version: 4, tasks: ["Old"], game: { xp: 40, tasksDone: 2 } }));
    await expect.poll(async () => (await readStorage(page, "sync")).todayTab).toMatchObject({
      version: STATE_VERSION, game: { xp: 40, tasksDone: 2, bossesDefeated: 0, loot: [] },
    });
    expect((await readStorage(page, "sync")).todayTabTrophies).toEqual({ trophies: [] });
  });

  test("the section follows the mode: Projects, Boss fights, adventures, Battles", async () => {
    const data = (skin) => savedState({
      skin,
      hero: { name: "Ash", classId: "bard", look: LOOK, titles: [], activeTitle: null },
      pet: { name: "Mochi", species: "mossling", color: "#7fb069" },
      monsters: { team: [{ id: "c1", line: "spark", nickname: "", bosses: 0 }], active: "c1", eggs: [] },
      projects: [{ id: "site", name: "Launch site", touchedOn: "2026-12-08", steps: [{ text: "Write copy", priority: 2, done: true }, "Buy domain"] }],
    });
    const cases = [
      ["plain", "Projects", "1/2 steps · untouched 4d", 0, "Projects"],
      ["hero", "Boss fights", "5 HP · restless", 1, "Projects"],
      ["pet", "Mochi's adventures", "1/2 steps · waiting", 0, "Adventures"],
      ["monster", "Battles", "5 HP · restless", 1, "Battles"],
    ];
    for (const [skin, heading, text, art, pageTitle] of cases) {
      // A fresh profile per case: openNewTab's wait for the page's first save assumes empty storage.
      const context = await launchWithExtension();
      const page = context.pages()[0] ?? (await context.newPage());
      await openNewTab(page, data(skin));
      await expect(page.locator("#bosses-heading")).toHaveText(heading);
      await expect(page.locator(".boss-line .hp-text")).toHaveText(text);
      await expect(page.locator(".boss-line .boss-art")).toHaveCount(art);
      await page.goto(PROJECTS_URL);
      await expect(page.locator("#page-heading")).toHaveText(pageTitle);
      await expect(page.locator(".boss .boss-art")).toHaveCount(art);
      await context.close();
    }
  });
});

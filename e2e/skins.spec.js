import { test, expect, openNewTab, savedState, taskRow, readStorage, EXTENSION_ID } from "./fixtures.js";

const url = (p) => `chrome-extension://${EXTENSION_ID}/${p}`;
const LOOK = { skin: "#d19f7a", hair: "bun", hairColor: "#2b2220" };

test.describe("skins: Pet and Monster mode", () => {
  test("adopt a pet; it shows on the new tab with its mood", async ({ page }) => {
    await openNewTab(page);
    await page.getByRole("link", { name: "Settings" }).click();
    await page.getByRole("radio", { name: /^Pet/ }).check();
    await page.getByRole("link", { name: "Adopt your pet →" }).click();
    await expect(page).toHaveURL(url("pet.html"));

    await page.getByRole("button", { name: "Adopt" }).click();
    await expect(page.locator("#pet-name-error")).toBeVisible();
    await page.getByLabel("Name").fill("Mochi");
    await page.getByRole("radio", { name: /^Emberkit/ }).check();
    await page.getByRole("radio", { name: "Lilac" }).check();
    await page.getByRole("button", { name: "Adopt" }).click();

    await expect(page.getByRole("heading", { name: "Mochi" })).toBeVisible();
    await expect(page.locator("#pet-sub")).toHaveText("Emberkit egg · hatches at level 2");
    await expect(page.locator("#pet-mood")).toContainText("Curious");
    await expect.poll(async () => (await readStorage(page, "sync")).todayTab).toMatchObject({
      skin: "pet", pet: { name: "Mochi", species: "emberkit", color: "#b388c9" },
    });

    await page.getByRole("link", { name: "← Back to today" }).click();
    await expect(page.locator("#hero-badge")).toHaveText("Mochi");
    await expect(page.locator("#hero-badge")).toHaveAttribute("aria-label", "Mochi, curious");
  });

  test("the pet hatches at level 2, with a message", async ({ page }) => {
    await openNewTab(page, savedState({
      tasks: [{ text: "Water plants", priority: 1 }],
      game: { xp: 80 },
      skin: "pet",
      pet: { name: "Mochi", species: "mossling", color: "#7fb069" },
    }));
    await (await taskRow(page, "Water plants")).getByRole("checkbox").check();
    await expect(page.locator(".system-msg")).toHaveText(["[Level Up! You are now Level 2]", "[Mochi hatched!]"]);
    await page.goto(url("pet.html"));
    await expect(page.locator("#pet-sub")).toHaveText("Baby Mossling · Level 2");
    await expect(page.locator("#pet-mood")).toContainText("Curious"); // one task isn't a full Top 3 yet
  });

  test("a pet whose owner has been away misses them (and never dies)", async ({ page }) => {
    await openNewTab(page, savedState({
      completedDays: ["2026-11-30"],
      skin: "pet",
      pet: { name: "Mochi", species: "driftle", color: "#81a4cd" },
    }));
    await expect(page.locator("#hero-badge")).toHaveAttribute("aria-label", "Mochi, sad");
    await page.goto(url("pet.html"));
    await expect(page.locator("#pet-mood")).toContainText("Missing you");
  });

  test("monster mode: choose a starter; bosses evolve it and can drop an egg", async ({ page }) => {
    await openNewTab(page, savedState({
      projects: [{ id: "abc", name: "Tidy desk", steps: ["Clear it"] }],
    }));
    await page.goto(url("monsters.html"));
    await page.getByRole("button", { name: /Pebbit/ }).click();
    await expect(page.getByRole("heading", { name: "Your team" })).toBeVisible();
    await expect(page.locator(".creature-name")).toHaveText(["Pebbit"]);
    await expect.poll(async () => (await readStorage(page, "sync")).todayTab.skin).toBe("monster");

    await page.goto(url("projects.html"));
    await page.getByRole("checkbox", { name: /Clear it/ }).click();
    await expect(page.locator(".system-msg", { hasText: "Pebbit evolved into Boulderoo!" })).toBeVisible();

    // Leave straight away: the save (which also deletes the project's item) must still land.
    await page.goto(url("monsters.html"));
    await expect(page.locator(".creature-name").first()).toHaveText("Boulderoo");
    const sync = await readStorage(page, "sync");
    expect(Object.keys(sync).filter((k) => k.startsWith("todayTabP:"))).toEqual([]);
    expect(sync.todayTabTrophies.trophies).toHaveLength(1);
  });

  test("eggs hatch after 5 more tasks", async ({ page }) => {
    await openNewTab(page, savedState({
      tasks: ["Task 1"],
      game: { tasksDone: 4 },
      skin: "monster",
      monsters: { team: [{ id: "c1", line: "spark", nickname: "", bosses: 0 }], active: "c1", eggs: [{ id: "eabc", line: "tide", since: 0 }] },
    }));
    await page.goto(url("monsters.html"));
    await expect(page.locator(".egg .creature-sub")).toHaveText("Hatches in 1 more task");

    await page.goto(url("newtab.html"));
    await (await taskRow(page, "Task 1")).getByRole("checkbox").check();
    await expect(page.locator(".system-msg", { hasText: "Egg hatched: Puddlepup!" })).toBeVisible();
    await page.goto(url("monsters.html"));
    await expect(page.locator(".creature-name")).toHaveText(["Zipkit", "Puddlepup"]);
    await expect(page.locator("#no-eggs")).toBeVisible();
  });

  test("nickname and make active", async ({ page }) => {
    await openNewTab(page, savedState({
      skin: "monster",
      monsters: { team: [{ id: "c1", line: "spark", nickname: "", bosses: 0 }, { id: "c2", line: "wisp", nickname: "", bosses: 0 }], active: "c1", eggs: [] },
    }));
    await page.goto(url("monsters.html"));
    await page.getByRole("button", { name: "Make Wispette active" }).click();
    await expect(page.locator(".creature.active .creature-name")).toHaveText("Wispette");
    await page.getByLabel("Nickname for Wispette").fill("Moth");
    await page.getByLabel("Nickname for Wispette").press("Enter");
    await expect(page.locator(".creature.active .creature-name")).toHaveText("Moth");
    await page.goto(url("newtab.html"));
    await expect(page.locator("#hero-badge")).toHaveText("Moth");
  });

  test("switching skins keeps every companion", async ({ page }) => {
    await openNewTab(page, savedState({
      hero: { name: "Ash", classId: "bard", look: LOOK, titles: [], activeTitle: null },
      pet: { name: "Mochi", species: "mossling", color: "#7fb069" },
    }));
    await expect(page.locator("#hero-badge")).toHaveText("Ash");
    await page.goto(url("settings.html"));
    await page.getByRole("radio", { name: /^Pet/ }).check();
    await expect(page.getByRole("link", { name: "Open pet page →" })).toBeVisible();
    await page.goto(url("newtab.html"));
    await expect(page.locator("#hero-badge")).toHaveText("Mochi");
    await page.goto(url("settings.html"));
    await page.getByRole("radio", { name: /^Plain/ }).check();
    await page.goto(url("newtab.html"));
    await expect(page.locator("#hero-badge")).toBeHidden();
    await expect(page.locator("#create-hero")).toHaveText("Choose a mode");
    const saved = (await readStorage(page, "sync")).todayTab;
    expect([saved.hero.name, saved.pet.name, saved.skin]).toEqual(["Ash", "Mochi", "plain"]);
  });
});

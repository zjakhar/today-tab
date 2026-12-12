// Generates the README screenshots in docs/screenshots/. Run with `npm run screenshots`.
// Not part of the test suite or CI: it only uses Playwright to drive the real extension with
// sample data, at a fixed date and time, so the images can be regenerated whenever the UI changes.

import { test } from "@playwright/test";
import { launchWithExtension, openNewTab, savedState, taskRow, at, NOW, TODAY, HERO_URL, EXTENSION_ID } from "../e2e/fixtures.js";

import { SAMPLE } from "./sample-data.js";

const OUT = "docs/screenshots";


async function open({ colorScheme = "light", data = SAMPLE } = {}) {
  const context = await launchWithExtension({
    viewport: { width: 900, height: 900 },
    deviceScaleFactor: 2, // crisp on high-DPI screens
    colorScheme,
  });
  const page = context.pages()[0] ?? (await context.newPage());
  await openNewTab(page, data);
  await page.mouse.move(0, 0); // no hover styling in the shot
  return { context, page };
}

const shoot = (page, name) => page.locator("main").screenshot({ path: `${OUT}/${name}.png`, animations: "disabled" });

test("main view, light", async () => {
  const { context, page } = await open();
  await shoot(page, "today-light");
  await context.close();
});

test("main view, dark", async () => {
  const { context, page } = await open({ colorScheme: "dark" });
  await shoot(page, "today-dark");
  await context.close();
});

test("dragging a task into the Top 3", async () => {
  const { context, page } = await open();
  const from = await (await taskRow(page, "Book dentist appointment")).locator(".task-text").boundingBox();
  const target = await (await taskRow(page, "30-minute run")).boundingBox();
  await page.mouse.move(from.x + 40, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + 40, target.y + 4, { steps: 10 });
  await shoot(page, "drag-to-top-3");
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await context.close();
});

test("first run", async () => {
  const { context, page } = await open({ data: null });
  await shoot(page, "first-run");
  await context.close();
});

test("open calendar menu", async () => {
  const { context, page } = await open();
  await page.getByText("Open calendar").click();
  await page.mouse.move(0, 0);
  // Just the lower part of the page: the calendar list, the footer and the open menu.
  const box = await page.locator("#calendar").boundingBox();
  const main = await page.locator("main").boundingBox();
  await page.screenshot({
    path: `${OUT}/calendar-menu.png`,
    clip: { x: main.x, y: box.y - 16, width: main.width, height: main.y + main.height - box.y + 16 },
    animations: "disabled",
  });
  await context.close();
});

test("priority and category menu", async () => {
  const { context, page } = await open();
  await (await taskRow(page, "30-minute run")).locator(".task-tags").click();
  await page.mouse.move(0, 0);
  const main = await page.locator("main").boundingBox();
  const list = await page.locator("#tasks").boundingBox();
  const menu = await page.locator(".task-menu").boundingBox();
  await page.screenshot({
    path: `${OUT}/task-menu.png`,
    clip: { x: main.x, y: list.y - 16, width: main.width, height: menu.y + menu.height - list.y + 32 },
    animations: "disabled",
  });
  await context.close();
});

test("character sheet", async () => {
  for (const colorScheme of ["light", "dark"]) {
    const { context, page } = await open({ colorScheme });
    await page.goto(HERO_URL);
    await page.locator("#sheet").waitFor();
    await page.screenshot({ path: `${OUT}/hero-sheet${colorScheme === "dark" ? "-dark" : ""}.png`, fullPage: true, animations: "disabled" });
    await context.close();
  }
});

test("create a hero", async () => {
  const { context, page } = await open({ data: savedState() });
  await page.goto(HERO_URL);
  await page.getByLabel("Name").fill("Rowan");
  await page.getByRole("radio", { name: /^Guardian/ }).check();
  await page.getByRole("radio", { name: "Long" }).check();
  await page.getByRole("radio", { name: "Copper" }).check();
  await page.getByLabel("Name").blur();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${OUT}/hero-create.png`, fullPage: true, animations: "disabled" });
  await context.close();
});

test("system messages", async () => {
  const data = savedState({
    tasks: [{ text: "Read two chapters", priority: 1, category: "learning" }, "Stretch"],
    game: { xp: 370, byCategory: { learning: 350 }, tasksDone: 99 },
    hero: { name: "Rowan", classId: "scholar", look: { skin: "#d19f7a", hair: "curly", hairColor: "#2b2220" }, titles: ["first-step"], activeTitle: null },
  });
  const { context, page } = await open({ colorScheme: "dark", data });
  await (await taskRow(page, "Read two chapters")).getByRole("checkbox").check();
  await page.locator(".system-msg").nth(3).waitFor();
  await page.waitForTimeout(500); // let the slide-in finish
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${OUT}/system-messages.png`, clip: { x: 300, y: 0, width: 600, height: 300 } });
  await context.close();
});

test("projects page", async () => {
  for (const colorScheme of ["light", "dark"]) {
    const { context, page } = await open({ colorScheme });
    await page.goto(`chrome-extension://${EXTENSION_ID}/projects.html`);
    await page.locator(".boss").first().waitFor();
    await page.mouse.move(0, 0);
    await page.screenshot({ path: `${OUT}/projects${colorScheme === "dark" ? "-dark" : ""}.png`, fullPage: true, animations: "disabled" });
    await context.close();
  }
});

test("pet and monster pages", async () => {
  const pet = savedState({ game: { xp: 700 }, completedDays: ["2026-12-10", "2026-12-11"], skin: "pet",
    pet: { name: "Mochi", species: "emberkit", color: "#e07a5f" } });
  let { context, page } = await open({ data: pet });
  await page.goto(`chrome-extension://${EXTENSION_ID}/pet.html`);
  await page.locator("#pet-view").waitFor();
  await page.screenshot({ path: `${OUT}/pet.png`, fullPage: true, animations: "disabled" });
  await context.close();

  const team = savedState({ game: { tasksDone: 12 }, skin: "monster", monsters: {
    team: [
      { id: "c1", line: "spark", nickname: "Bolt", bosses: 3 },
      { id: "c2", line: "sprout", nickname: "", bosses: 1 },
      { id: "c3", line: "tide", nickname: "", bosses: 0 },
      { id: "c4", line: "wisp", nickname: "", bosses: 0 },
    ],
    active: "c1",
    eggs: [{ id: "e9", line: "ember", since: 10 }],
  } });
  ({ context, page } = await open({ data: team, colorScheme: "dark" }));
  await page.goto(`chrome-extension://${EXTENSION_ID}/monsters.html`);
  await page.locator("#team-view").waitFor();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${OUT}/monsters-dark.png`, fullPage: true, animations: "disabled" });
  await context.close();

  ({ context, page } = await open({ data: savedState() }));
  await page.goto(`chrome-extension://${EXTENSION_ID}/monsters.html`);
  await page.locator("#starter").waitFor();
  await page.mouse.move(0, 0);
  await page.screenshot({ path: `${OUT}/monster-starters.png`, fullPage: true, animations: "disabled" });
  await context.close();
});

test("plain mode with projects", async () => {
  const data = savedState({
    tasks: [{ text: "Sort boxes", stepRef: "garage:s0", priority: 2 }, "Stretch", "Call the bank"],
    projects: [
      { id: "site", name: "Launch my portfolio site", category: "learning", steps: [{ text: "Pick a domain", done: true, priority: 2 }, { text: "Design cards", priority: 1 }, "Deploy"] },
      { id: "garage", name: "Clear out the garage", touchedOn: "2026-12-08", steps: [{ text: "Sort boxes", priority: 2 }, "Donate bikes"] },
    ],
  });
  const { context, page } = await open({ data });
  await page.screenshot({ path: `${OUT}/plain-projects.png`, fullPage: true, animations: "disabled" });
  await context.close();
});

test("focus timer running", async () => {
  const data = { ...savedState({ tasks: [{ text: "Write the case study", priority: 1, category: "learning" }, "Stretch", "Call the bank"] }) };
  const { context, page } = await open({ data });
  await page.clock.setSystemTime(new Date(Date.now() + 60_000)); // alarms use real time (see e2e/focus.spec.js)
  await page.reload();
  await page.locator("#focus-task").selectOption({ label: "Write the case study" });
  await page.getByRole("button", { name: "Start" }).click();
  await page.clock.fastForward("07:25");
  await page.clock.runFor(1000);
  await page.locator("#focus").screenshot({ path: `${OUT}/focus-running.png`, animations: "disabled" });
  await page.getByRole("button", { name: "Stop" }).click();
  await page.locator("main").screenshot({ path: `${OUT}/focus-idle.png`, animations: "disabled" });
  await context.close();
});

test("settings with Todoist", async () => {
  const { context, page } = await open({ data: savedState({}) });
  await page.goto(page.url().replace("newtab.html", "settings.html"));
  await page.locator("#todoist").scrollIntoViewIfNeeded();
  await page.locator("main").screenshot({ path: `${OUT}/settings.png`, animations: "disabled" });
  await context.close();
});

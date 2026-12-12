// Chrome Web Store screenshots (1280×800, the size the store asks for) and a short demo video.
// Run with `npm run store-assets`. Output: docs/store/.

import { test } from "@playwright/test";
import { mkdirSync, renameSync, rmSync } from "node:fs";
import { launchWithExtension, openNewTab, savedState, taskRow, EXTENSION_ID } from "../e2e/fixtures.js";
import { SAMPLE } from "./sample-data.js";

const OUT = "docs/store";
const SIZE = { width: 1280, height: 800 };
const url = (page) => `chrome-extension://${EXTENSION_ID}/${page}.html`;

async function open(data, options = {}) {
  const context = await launchWithExtension({ viewport: SIZE, deviceScaleFactor: 1, ...options });
  const page = context.pages()[0] ?? (await context.newPage());
  await openNewTab(page, data);
  await page.mouse.move(0, 0);
  return { context, page };
}

const shot = (page, name) => page.screenshot({ path: `${OUT}/${name}.png`, animations: "disabled" });

test("1 today, hero mode", async () => {
  const { context, page } = await open({ ...SAMPLE, todayTab: { ...SAMPLE.todayTab, skin: "hero" } });
  await shot(page, "1-today");
  await context.close();
});

test("2 projects as bosses", async () => {
  const { context, page } = await open(SAMPLE);
  await page.goto(url("projects"));
  await page.locator(".boss").first().waitFor();
  await shot(page, "2-projects");
  await context.close();
});

test("3 hero sheet, dark", async () => {
  const { context, page } = await open(SAMPLE, { colorScheme: "dark" });
  await page.goto(url("hero"));
  await page.locator("#sheet").waitFor();
  await shot(page, "3-hero");
  await context.close();
});

test("4 monsters", async () => {
  const data = savedState({ game: { tasksDone: 12 }, skin: "monster", monsters: {
    team: [
      { id: "c1", line: "spark", nickname: "Bolt", bosses: 3 },
      { id: "c2", line: "sprout", nickname: "", bosses: 1 },
      { id: "c3", line: "tide", nickname: "", bosses: 0 },
    ],
    active: "c1",
    eggs: [{ id: "e9", line: "ember", since: 10 }],
  } });
  const { context, page } = await open(data);
  await page.goto(url("monsters"));
  await page.locator("#team-view").waitFor();
  await shot(page, "4-monsters");
  await context.close();
});

test("5 plain mode and focus timer", async () => {
  const data = savedState({
    tasks: [{ text: "Write the case study", priority: 1, category: "learning" }, { text: "Stretch", done: true, category: "fitness" }, "Call the bank"],
    projects: [{ id: "site", name: "Launch my portfolio site", steps: [{ text: "Pick a domain", done: true }, "Design cards", "Deploy"] }],
  });
  const { context, page } = await open(data);
  await page.clock.setSystemTime(new Date(Date.now() + 60_000)); // alarms run on real time
  await page.reload();
  await page.locator("#focus-task").selectOption({ label: "Write the case study" });
  await page.getByRole("button", { name: "Start" }).click();
  await page.clock.fastForward("06:12");
  await page.mouse.move(0, 0);
  await shot(page, "5-focus");
  await context.close();
});

test("demo video", async () => {
  test.setTimeout(90_000);
  const dir = `${OUT}/video-tmp`;
  rmSync(dir, { recursive: true, force: true });
  const data = savedState({
    tasks: [{ text: "Review Sam's pull request", priority: 2, category: "learning" }, { text: "30-minute run", category: "fitness" }, "Reply to landlord"],
    completedDays: ["2026-12-09", "2026-12-10", "2026-12-11"],
    game: { xp: 260, tasksDone: 14 },
    skin: "hero",
    hero: { name: "Rowan", classId: "scholar", look: { skin: "#d19f7a", hair: "curly", hairColor: "#2b2220" }, titles: ["first-step"], activeTitle: "first-step" },
    projects: [{ id: "site", name: "Launch my portfolio site", bossType: "wyrm", steps: [{ text: "Pick a domain", done: true }, { text: "Design the cards", priority: 2 }] }],
  });
  const { context, page } = await open(data, { recordVideo: { dir, size: SIZE } });
  const pause = (ms) => page.waitForTimeout(ms);
  await pause(1500);
  const add = page.locator(".add input");
  await add.click();
  await add.pressSequentially("Plan the sprint p1 #planning", { delay: 60 });
  await add.press("Enter");
  await pause(800);
  for (const text of ["Review Sam's pull request", "30-minute run", "Reply to landlord"]) {
    await (await taskRow(page, text)).getByRole("checkbox").check();
    await pause(1100);
  }
  await pause(1200);
  await page.getByRole("link", { name: "All projects →" }).click();
  await page.locator(".boss").first().waitFor();
  await pause(1200);
  await page.locator(".boss").first().getByRole("checkbox", { name: /Design the cards/ }).click(); // the final blow removes the card: click, not check
  await pause(2500);
  await page.goto(url("hero"));
  await pause(2500);
  const video = page.video();
  await context.close();
  mkdirSync(OUT, { recursive: true });
  renameSync(await video.path(), `${OUT}/demo.webm`);
  rmSync(dir, { recursive: true, force: true });
});

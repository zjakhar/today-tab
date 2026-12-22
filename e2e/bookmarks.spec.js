// Bookmarks. Chrome's permission prompt can't be answered from a test, so the row is tested with a
// copy of the extension whose manifest grants "bookmarks" and "favicon" up front. What happens
// before that (the first-visit card, "No thanks", Settings) runs on the real extension.

import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test, expect, launchWithExtension, openNewTab, savedState, EXTENSION_PATH, NEWTAB_URL } from "./fixtures.js";

const granted = test.extend({
  extensionCopy: async ({}, use) => {
    const dir = mkdtempSync(path.join(tmpdir(), "daily-safar-"));
    for (const name of ["background.js", "newtab.html", "newtab.css", "hero.css", "skins.css", "settings.html", "src", "icons"]) {
      cpSync(path.join(EXTENSION_PATH, name), path.join(dir, name), { recursive: true });
    }
    const manifest = JSON.parse(readFileSync(path.join(EXTENSION_PATH, "manifest.json"), "utf8"));
    manifest.permissions.push(...manifest.optional_permissions);
    delete manifest.optional_permissions;
    writeFileSync(path.join(dir, "manifest.json"), JSON.stringify(manifest));
    await use(dir);
    rmSync(dir, { recursive: true, force: true });
  },
  context: async ({ extensionCopy }, use) => {
    const context = await launchWithExtension({ extensionPath: extensionCopy, viewport: { width: 1280, height: 800 } });
    await use(context);
    await context.close();
  },
});

const row = (page) => page.getByRole("navigation", { name: "Bookmarks" });
const panel = (page) => page.getByRole("dialog", { name: "Bookmarks" });
const card = (page) => page.getByText("Want your bookmarks up here?");
/** Names on the row that are in view, in order, without "+N" and "All bookmarks". */
const shown = (page) => page.locator(".bm-slot:not(.bm-more):not([hidden]) .bm-item").evaluateAll((nodes) => nodes.map((n) => n.title));

/** Fill Chrome's own bookmarks from [title, url] or [title, [children]], then open a new tab. */
async function seed(page, bar, other = []) {
  await page.goto(NEWTAB_URL);
  await page.evaluate(async ([barItems, otherItems]) => {
    const [root] = await chrome.bookmarks.getTree();
    const add = async (parentId, items) => {
      for (const [title, value] of items) {
        const node = await chrome.bookmarks.create({ parentId, title, ...(typeof value === "string" && { url: value }) });
        if (Array.isArray(value)) await add(node.id, value);
      }
    };
    await add(root.children[0].id, barItems);
    await add(root.children[1].id, otherItems);
  }, [bar, other]);
  await openNewTab(page, savedState({ tasks: ["Existing"] }));
}

const BAR = [
  ["Mail", "https://mail.example/"],
  ["Work", [
    ["Sprint board", "https://board.example/"],
    ["Onboarding", [["Guide", "https://guide.example/"]]],
  ]],
  ["Docs", "https://docs.example/"],
];
const OTHER = [["Lentil soup", "https://soup.example/lentil"], ["Trail maps", "https://maps.example/"]];

test.describe("bookmarks: before they're turned on", () => {
  test("asks once; No thanks is remembered, and Settings can bring them back", async ({ page }) => {
    await openNewTab(page);
    await expect(card(page)).toBeVisible();
    await expect(page.getByRole("button", { name: "All bookmarks" })).toHaveCount(0);

    await page.getByRole("button", { name: "No thanks" }).click();
    await expect(card(page)).toBeHidden();
    await page.reload();
    await expect(page.locator("#date")).not.toBeEmpty();
    await expect(row(page)).toBeHidden();

    await page.goto(NEWTAB_URL.replace("newtab.html", "settings.html"));
    await expect(page.getByRole("switch", { name: "Show my bookmarks on the new tab" })).not.toBeChecked();
  });

  test("the manifest keeps both permissions optional, so an update never switches the extension off", async ({ page }) => {
    await openNewTab(page);
    const manifest = await page.evaluate(() => chrome.runtime.getManifest());
    expect(manifest.optional_permissions).toEqual(["bookmarks", "favicon"]);
    expect(manifest.permissions).not.toContain("bookmarks");
    expect(await page.evaluate(() => typeof chrome.bookmarks)).toBe("undefined");
  });

  test("if Chrome doesn't grant the permission, the card stays and says so", async ({ page }) => {
    await openNewTab(page);
    await expect(card(page)).toBeVisible();
    await page.evaluate(() => (chrome.permissions.request = async () => false));
    await page.getByRole("button", { name: "Show my bookmarks" }).click();
    await expect(page.getByText("Chrome didn't get your OK")).toBeVisible();
    await expect(card(page)).toBeVisible();
  });
});

granted.describe("bookmarks: the row", () => {
  granted("shows the bookmarks bar in order, above the page, without pushing the tasks away", async ({ page }) => {
    await seed(page, BAR, OTHER);
    await expect.poll(() => shown(page)).toEqual(["Mail", "Work", "Docs"]);
    await expect(page.getByRole("link", { name: "Mail" })).toHaveAttribute("href", "https://mail.example/");
    await expect(page.locator(".bm-more")).toBeHidden();
    const box = await row(page).boundingBox();
    expect(box.y).toBe(0);
    expect(box.height).toBeLessThan(60);
    const main = await page.locator("main").boundingBox();
    expect(main.y).toBeGreaterThanOrEqual(box.height - 1);
    expect(Math.abs(main.x + main.width / 2 - 640)).toBeLessThan(12); // still centred (give or take a scrollbar)
    // Items sit side by side, never over each other or over "All bookmarks".
    const edges = await page.locator(".bm-slot:not([hidden]), .bm-all").evaluateAll((nodes) =>
      nodes.map((n) => n.getBoundingClientRect()).map(({ left, right }) => ({ left, right }))
    );
    for (let i = 1; i < edges.length; i++) expect(edges[i].left).toBeGreaterThanOrEqual(edges[i - 1].right - 0.5);
  });

  granted("folders open in place, and folders inside them too", async ({ page }) => {
    await seed(page, BAR);
    const work = page.getByRole("button", { name: "Work" });
    await work.click();
    const menu = page.getByRole("group", { name: "Work" });
    await expect(menu.getByRole("link", { name: "Sprint board" })).toBeFocused();
    await menu.getByRole("button", { name: "Onboarding" }).click();
    await expect(menu.getByRole("link", { name: "Guide" })).toBeVisible();
    await menu.getByRole("button", { name: "Back from Onboarding" }).click();
    await expect(menu.getByRole("link", { name: "Sprint board" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(work).toBeFocused();

    await work.click();
    await page.locator("#date").click(); // a click anywhere else closes it
    await expect(menu).toHaveCount(0);
  });

  granted("what doesn't fit goes behind +N; small windows show icons only", async ({ page }) => {
    const many = Array.from({ length: 30 }, (_, i) => [`Bookmark number ${i + 1}`, `https://n${i + 1}.example/`]);
    await seed(page, many);
    await expect(page.locator(".bm-more")).toBeVisible();
    const wide = await shown(page);
    expect(wide.length).toBeGreaterThan(3);
    await expect(page.locator(".bm-more button")).toHaveText(`+${30 - wide.length}`);
    await page.locator(".bm-more button").click();
    await expect(page.locator(".bm-menu a")).toHaveCount(30 - wide.length);
    const menu = await page.locator(".bm-menu").boundingBox();
    expect(menu.x + menu.width).toBeLessThanOrEqual(1280);
    expect(menu.y + menu.height).toBeLessThanOrEqual(800);

    await page.setViewportSize({ width: 420, height: 800 });
    await expect(page.locator(".bm-item .bm-name").first()).toBeHidden();
    await expect.poll(async () => (await shown(page)).length).toBeGreaterThan(3);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBe(0);
    await expect(page.getByRole("button", { name: "All bookmarks" })).toBeVisible();
  });

  granted("follows changes made in Chrome", async ({ page }) => {
    await seed(page, BAR);
    await expect.poll(() => shown(page)).toEqual(["Mail", "Work", "Docs"]);
    await page.evaluate(async () => {
      const [mail] = await chrome.bookmarks.search({ title: "Mail" });
      await chrome.bookmarks.remove(mail.id);
    });
    await page.clock.runFor(500);
    await expect.poll(() => shown(page)).toEqual(["Work", "Docs"]);
  });

  granted("empty bar: only All bookmarks. No bookmarks at all: nothing", async ({ page }) => {
    await seed(page, [], OTHER);
    await expect(page.getByRole("button", { name: "All bookmarks" })).toBeVisible();
    expect(await shown(page)).toEqual([]);
    await page.evaluate(async () => {
      for (const b of await chrome.bookmarks.search({ query: "example" })) await chrome.bookmarks.remove(b.id);
    });
    await page.reload();
    await expect(page.locator("#date")).not.toBeEmpty();
    await expect(row(page)).toBeHidden();
  });

  granted("the switch in Settings hides the row", async ({ page }) => {
    await seed(page, BAR);
    await page.goto(NEWTAB_URL.replace("newtab.html", "settings.html"));
    const toggle = page.getByRole("switch", { name: "Show my bookmarks on the new tab" });
    await expect(toggle).toBeChecked();
    await toggle.click();
    await expect(page.getByText("Your bookmarks in Chrome are untouched.")).toBeVisible();
    await openNewTab(page);
    await expect(row(page)).toBeHidden();
    await expect(card(page)).toHaveCount(0);
  });
});

granted.describe("bookmarks: the panel", () => {
  granted("lists every folder, and finds a bookmark in any of them", async ({ page }) => {
    await seed(page, BAR, OTHER);
    await page.getByRole("button", { name: "All bookmarks" }).click();
    await expect(page.getByPlaceholder("Search 6 bookmarks")).toBeFocused();
    await expect(panel(page).getByRole("link", { name: "Mail" })).toBeVisible();
    // Down the right edge, clear of the tasks at this size.
    const side = await panel(page).boundingBox();
    expect(side).toMatchObject({ y: 0, height: 800, width: 340 });
    const main = await page.locator("main").boundingBox();
    expect(side.x).toBeGreaterThanOrEqual(main.x + main.width);
    await panel(page).getByText("Other bookmarks").click();
    await expect(panel(page).getByRole("link", { name: "Trail maps" })).toBeVisible();

    await page.getByLabel("Search bookmarks").fill("soup");
    await expect(panel(page).getByRole("link")).toHaveCount(1);
    await expect(panel(page).locator("mark")).toHaveText("soup");
    await expect(panel(page).getByText("1 of 6.")).toBeVisible();
    await page.getByLabel("Search bookmarks").fill("zebra");
    await expect(panel(page).getByText("No bookmarks match")).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "All bookmarks" })).toBeFocused();
  });

  granted("Enter opens the first match", async ({ page, context }) => {
    await context.route("https://soup.example/**", (route) => route.fulfill({ contentType: "text/html", body: "<h1>Soup</h1>" }));
    await seed(page, BAR, OTHER);
    await page.getByRole("button", { name: "All bookmarks" }).click();
    await page.getByLabel("Search bookmarks").fill("soup");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { name: "Soup" })).toBeVisible();
    expect(page.url()).toBe("https://soup.example/lentil");
  });
});

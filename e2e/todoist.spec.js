import { test, expect, openNewTab, savedState, taskTexts, taskRow, readStorage, EXTENSION_ID } from "./fixtures.js";

const SETTINGS_URL = `chrome-extension://${EXTENSION_ID}/settings.html`;
const PROJECTS_URL = `chrome-extension://${EXTENSION_ID}/projects.html`;
const TOKEN = "0123456789abcdef0123456789abcdef01234567";

/**
 * A fake Todoist API v1 in memory, behind page routing: the tests never reach the real one.
 * `today` and project tasks are active tasks; closing one marks it checked (it leaves the lists).
 */
async function fakeTodoist(context, { today = [], projects = [] } = {}) {
  const tasks = new Map();
  for (const t of today) tasks.set(t.id, { project_id: "inbox", priority: 1, ...t, checked: false, today: true });
  for (const p of projects) for (const t of p.tasks) tasks.set(t.id, { project_id: p.id, priority: 1, ...t, checked: false });
  const calls = [];
  await context.route("https://api.todoist.com/api/v1/**", async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    calls.push(`${req.method()} ${url.pathname.replace("/api/v1", "")}`);
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body), headers: { "access-control-allow-origin": "*" } });
    if (req.headers().authorization !== `Bearer ${TOKEN}`) return json({ error: "Unauthorized" }, 401);
    const path = url.pathname.replace("/api/v1", "");
    const list = (items) => json({ results: items, next_cursor: null });
    if (path === "/projects") return list(projects.map((p) => ({ id: p.id, name: p.name, is_archived: false })));
    if (path === "/tasks/filter") return list([...tasks.values()].filter((t) => t.today && !t.checked));
    if (path === "/tasks") return list([...tasks.values()].filter((t) => t.project_id === url.searchParams.get("project_id") && !t.checked));
    const m = path.match(/^\/tasks\/([^/]+)(?:\/(close|reopen))?$/);
    if (m) {
      const t = tasks.get(m[1]);
      if (!t || (t.checked && !m[2])) return json({ error: "Not found" }, 404);
      if (m[2] === "close") t.checked = true;
      if (m[2] === "reopen") t.checked = false;
      return m[2] ? route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } }) : json(t);
    }
    return json({ error: "unexpected" }, 500);
  });
  return { tasks, calls };
}

async function connect(page) {
  await page.evaluate((token) => chrome.storage.local.set({ todoistToken: token }), TOKEN);
}

test.describe("Todoist", () => {
  test("connecting in Settings checks the token and keeps it on this computer only", async ({ context, page }) => {
    await fakeTodoist(context);
    await page.goto(SETTINGS_URL);
    await page.getByLabel("Your Todoist API token").fill("wrong");
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.getByRole("status")).toHaveText(/didn't accept the token/);

    await page.getByLabel("Your Todoist API token").fill(TOKEN);
    await page.getByRole("button", { name: "Connect" }).click();
    await expect(page.getByText("Connected on this computer.")).toBeVisible();
    expect((await readStorage(page, "local")).todoistToken).toBe(TOKEN);
    expect(JSON.stringify(await readStorage(page, "sync"))).not.toContain(TOKEN);

    await page.getByRole("button", { name: "Disconnect" }).click();
    await expect(page.getByLabel("Your Todoist API token")).toBeVisible();
    expect((await readStorage(page, "local")).todoistToken).toBeUndefined();
  });

  test("today's tasks come in; checking one off here completes it in Todoist", async ({ context, page }) => {
    const todoist = await fakeTodoist(context, { today: [{ id: "111", content: "Pay rent", priority: 4 }, { id: "222", content: "Email Sam" }] });
    await openNewTab(page, savedState({ tasks: ["Stretch"] }));
    await connect(page);
    await page.reload();
    await expect.poll(() => taskTexts(page)).toEqual(["Stretch", "Pay rent", "Email Sam"]);
    await expect((await taskRow(page, "Pay rent")).locator(".pill")).toHaveText(["P1"]);

    await (await taskRow(page, "Pay rent")).getByRole("checkbox").check();
    await expect.poll(() => todoist.tasks.get("111").checked).toBe(true);
    await (await taskRow(page, "Pay rent")).getByRole("checkbox").uncheck();
    await expect.poll(() => todoist.tasks.get("111").checked).toBe(false);

    // Reloading doesn't add them twice.
    await page.reload();
    await expect.poll(() => taskTexts(page)).toEqual(["Stretch", "Pay rent", "Email Sam"]);
  });

  test("completed in Todoist: checked off here, with its XP; moved to another day: leaves today", async ({ context, page }) => {
    const todoist = await fakeTodoist(context, { today: [{ id: "111", content: "Pay rent", priority: 4 }, { id: "222", content: "Email Sam" }] });
    await openNewTab(page, savedState({}));
    await connect(page);
    await page.reload();
    await expect.poll(() => taskTexts(page)).toEqual(["Pay rent", "Email Sam"]);

    todoist.tasks.get("111").checked = true; // completed in Todoist
    todoist.tasks.get("222").today = false; // rescheduled
    await page.reload();
    await expect.poll(() => taskTexts(page)).toEqual(["Pay rent"]);
    await expect((await taskRow(page, "Pay rent")).getByRole("checkbox")).toBeChecked();
    await expect(page.locator("#xp-text")).toHaveText("30 / 100 XP");
  });

  test("deleting a Todoist task here keeps it off today's list", async ({ context, page }) => {
    await fakeTodoist(context, { today: [{ id: "111", content: "Pay rent" }] });
    await openNewTab(page, savedState({}));
    await connect(page);
    await page.reload();
    await expect.poll(() => taskTexts(page)).toEqual(["Pay rent"]);
    await (await taskRow(page, "Pay rent")).getByRole("button", { name: `Remove "Pay rent"` }).click();
    await expect.poll(() => taskTexts(page)).toEqual([]);
    await page.reload();
    await page.waitForTimeout(500);
    await expect.poll(() => taskTexts(page)).toEqual([]);
  });

  test("a Todoist project imports as a project; its steps sync both ways", async ({ context, page }) => {
    const todoist = await fakeTodoist(context, {
      projects: [{ id: "p1", name: "Kitchen remodel", tasks: [{ id: "k1", content: "Pick tiles", priority: 3 }, { id: "k2", content: "Book plumber" }] }],
    });
    await openNewTab(page, savedState({}));
    await connect(page);
    await page.goto(PROJECTS_URL);
    await expect(page.getByLabel("Import from Todoist")).toHaveValue("p1");
    await page.getByRole("button", { name: "Import" }).click();
    await expect(page.getByRole("status").first()).toHaveText("Imported Kitchen remodel with 2 steps.");
    const card = page.locator(".boss", { hasText: "Kitchen remodel" });
    await expect(card.locator(".step-text")).toHaveText(["Pick tiles", "Book plumber"]);
    await expect(page.locator("#todoist-project option")).toHaveJSProperty("disabled", true);

    // Checked here → closed in Todoist.
    await card.getByRole("checkbox", { name: /Pick tiles/ }).check();
    await expect.poll(() => todoist.tasks.get("k1").checked).toBe(true);

    // Completed in Todoist → done here, which finishes the project.
    todoist.tasks.get("k2").checked = true;
    await page.reload();
    await expect(page.locator(".boss", { hasText: "Kitchen remodel" })).toHaveCount(0);
    await expect(page.locator("#trophies li")).toHaveCount(1);
  });
});

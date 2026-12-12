import {
  test,
  expect,
  openNewTab,
  savedState,
  addTask,
  taskTexts,
  taskRow,
  dragTask,
} from "./fixtures.js";

test.describe("tasks", () => {
  test("adds three tasks, checks them off, and keeps them after a reload", async ({ page }) => {
    await openNewTab(page);
    await expect(page.locator("#date")).toHaveText("Saturday, December 12");
    await expect(page.locator(".task.add input")).toHaveAttribute("placeholder", /most important/);

    for (const text of ["Write report", "Gym", "Call mom"]) await addTask(page, text);
    await expect.poll(() => taskTexts(page)).toEqual(["Write report", "Gym", "Call mom"]);
    await expect(page.locator("#progress")).toHaveText("0/3");

    for (const text of ["Write report", "Gym", "Call mom"]) {
      await (await taskRow(page, text)).getByRole("checkbox").check();
    }
    await expect(page.locator("#progress")).toHaveText("3/3");
    await expect(page.locator("#done-message")).toBeVisible();
    await expect(page.locator("#streak")).toHaveText("1-day streak");

    await page.reload();
    await expect.poll(() => taskTexts(page)).toEqual(["Write report", "Gym", "Call mom"]);
    await expect(page.locator(".task[data-id] input[type=checkbox]:checked")).toHaveCount(3);
  });

  test("a fourth task goes under Also today and doesn't count toward the Top 3", async ({ page }) => {
    await openNewTab(page, savedState({ tasks: ["a", "b", "c"] }));
    await expect(page.locator("#extra")).toBeVisible(); // holds the add row once the Top 3 is full
    await addTask(page, "d");

    await expect(page.locator("#tasks .task[data-id]")).toHaveCount(3);
    await expect(page.locator("#extra-tasks .task[data-id]")).toHaveCount(1);

    for (const text of ["a", "b", "c"]) await (await taskRow(page, text)).getByRole("checkbox").check();
    await expect(page.locator("#progress")).toHaveText("3/3");
    await expect(page.locator("#done-message")).toBeVisible(); // "d" is still open
  });

  test("editing a task saves on Enter, and clearing its text removes it", async ({ page }) => {
    await openNewTab(page, savedState({ tasks: ["Draft", "Keep me"] }));

    const draft = (await taskRow(page, "Draft")).locator(".task-text");
    await draft.click();
    await draft.fill("Final version");
    await draft.press("Enter");
    await expect.poll(() => taskTexts(page)).toEqual(["Final version", "Keep me"]);

    const final = (await taskRow(page, "Final version")).locator(".task-text");
    await final.click();
    await final.fill("");
    await final.press("Enter");
    await expect.poll(() => taskTexts(page)).toEqual(["Keep me"]);

    await page.reload();
    await expect.poll(() => taskTexts(page)).toEqual(["Keep me"]);
  });

  test("dragging a card from Also today into the Top 3", async ({ page }) => {
    await openNewTab(page, savedState({ tasks: ["a", "b", "c", "d", "e"] }));

    await dragTask(page, "e", { above: "a" });
    await expect.poll(() => taskTexts(page)).toEqual(["e", "a", "b", "c", "d"]);
    await expect(page.locator("#extra-tasks .task[data-id]")).toHaveCount(2); // "c" was pushed out

    await page.reload(); // the new order was saved
    await expect.poll(() => taskTexts(page)).toEqual(["e", "a", "b", "c", "d"]);
  });

  test("Escape cancels a drag", async ({ page }) => {
    await openNewTab(page, savedState({ tasks: ["a", "b", "c"] }));
    const from = await (await taskRow(page, "c")).locator(".task-text").boundingBox();
    await page.mouse.move(from.x + 20, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 20, from.y - 80, { steps: 10 });
    await expect(page.locator(".task.dragging")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await page.mouse.up();
    await expect.poll(() => taskTexts(page)).toEqual(["a", "b", "c"]);
  });

  test("a click on the text edits instead of dragging", async ({ page }) => {
    await openNewTab(page, savedState({ tasks: ["a", "b"] }));
    const text = (await taskRow(page, "b")).locator(".task-text");
    await text.click();
    await expect(text).toBeFocused();
    await expect(page.locator(".task.dragging")).toHaveCount(0);
    await expect.poll(() => taskTexts(page)).toEqual(["a", "b"]);
  });

  test("Alt+ArrowUp / Alt+ArrowDown move a task and keep the cursor in it", async ({ page }) => {
    await openNewTab(page, savedState({ tasks: ["a", "b", "c", "d"] }));
    await (await taskRow(page, "d")).locator(".task-text").click();

    await page.keyboard.press("Alt+ArrowUp");
    await expect.poll(() => taskTexts(page)).toEqual(["a", "b", "d", "c"]); // "d" joined the Top 3
    await expect((await taskRow(page, "d")).locator(".task-text")).toBeFocused();

    await page.keyboard.press("Alt+ArrowDown");
    await expect.poll(() => taskTexts(page)).toEqual(["a", "b", "c", "d"]);
  });

  test("the streak continues from previous days", async ({ page }) => {
    await openNewTab(
      page,
      savedState({ tasks: ["a", "b", "c"], completedDays: ["2026-12-10", "2026-12-11"] })
    );
    await expect(page.locator("#streak")).toHaveText("2-day streak"); // alive until today ends

    for (const text of ["a", "b", "c"]) await (await taskRow(page, text)).getByRole("checkbox").check();
    await expect(page.locator("#streak")).toHaveText("3-day streak");
  });

  test("at midnight an open tab rolls over, carrying unfinished tasks", async ({ page }) => {
    await openNewTab(page, savedState({ tasks: ["a", "b", "c", "d", "e"] }));
    for (const text of ["a", "b", "c"]) await (await taskRow(page, text)).getByRole("checkbox").check();

    // 9:00 AM → 12:00:30 AM the next day. fastForward fires the page's 1-minute check once.
    await page.clock.fastForward("15:00:30");

    await expect(page.locator("#date")).toHaveText("Sunday, December 13");
    await expect.poll(() => taskTexts(page)).toEqual(["d", "e"]); // finished a, b, c dropped
    await expect(page.locator("#tasks .task[data-id] input:checked")).toHaveCount(0);
    await expect(page.locator("#progress")).toHaveText("0/3");
    await expect(page.locator("#streak")).toHaveText("1-day streak"); // yesterday's Top 3 counted
  });

  test("opening the page on a later day carries the last day's unfinished tasks", async ({ page }) => {
    // Saved on the 11th and not opened since: Today's page should pick up where it left off.
    await openNewTab(
      page,
      savedState({
        date: "2026-12-11",
        tasks: [{ text: "Done yesterday", done: true }, "Still to do", { text: "From event", eventId: "outlook:x" }],
      })
    );
    await expect(page.locator("#date")).toHaveText("Saturday, December 12");
    await expect.poll(() => taskTexts(page)).toEqual(["Still to do", "From event"]);
  });
});

test.describe("footer", () => {
  test("with no streak, the footer invites you to start one", async ({ page }) => {
    await openNewTab(page);
    await expect(page.locator("#streak")).toHaveText("Start a streak today");
  });

  test("the Open calendar menu lists each calendar and closes on Escape or a click outside", async ({ page }) => {
    await openNewTab(page);
    const toggle = page.getByText("Open calendar");
    const outlook = page.getByRole("link", { name: "Outlook" });
    const google = page.getByRole("link", { name: "Google Calendar" });
    await expect(outlook).toBeHidden();

    await toggle.click();
    await expect(outlook).toHaveAttribute("href", "https://outlook.live.com/calendar/view/day");
    await expect(google).toHaveAttribute("href", "https://calendar.google.com/calendar/r/day");
    await expect(outlook).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(outlook).toBeHidden();
    await expect(page.locator(".calendar-menu summary")).toBeFocused();

    await toggle.click();
    await expect(google).toBeVisible();
    await page.locator("h1").click();
    await expect(google).toBeHidden();
  });
});

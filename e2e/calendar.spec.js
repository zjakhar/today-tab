// Calendar tests never sign in for real. They either seed the saved event cache, or seed an
// Outlook token and answer Microsoft Graph with page routing, so they run offline and in CI.

import { test, expect, openNewTab, savedState, taskTexts, taskRow, at, NOW, TODAY } from "./fixtures.js";

const event = (id, title, from, to, extra = {}) => ({
  id,
  title,
  allDay: false,
  start: at(from).getTime(),
  end: at(to).getTime(),
  link: null,
  ...extra,
});

/** A calendar cache as calendar-view.js saves it, fetched "now" so the page won't refetch. */
const calendarCache = (providers) => ({
  todayTabCalendar: Object.fromEntries(
    Object.entries(providers).map(([id, events]) => [
      id,
      { connected: true, date: TODAY, fetchedAt: NOW.getTime(), events },
    ])
  ),
});

const eventTitles = (page) => page.locator(".event-title").allTextContents();

test.describe("calendar", () => {
  test("offers to connect both calendars when neither is connected", async ({ page }) => {
    await openNewTab(page);
    await expect(page.getByRole("button", { name: "Connect Outlook" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Connect Google Calendar" })).toBeVisible();
    await expect(page.locator(".calendar-refresh")).toBeHidden();
  });

  test("merges both calendars: all-day first, ended events hidden, sorted by time", async ({ page }) => {
    await openNewTab(page, {
      ...calendarCache({
        outlook: [
          event("o1", "Dentist", "14:00", "16:00"),
          event("o2", "Breakfast", "07:00", "08:00"), // already over at 9:00
        ],
        google: [
          event("g1", "Standup", "10:00", "10:15"),
          { id: "g2", title: "Holiday", allDay: true, start: TODAY, end: "2026-12-13", link: null },
        ],
      }),
    });

    expect(await eventTitles(page)).toEqual(["Holiday", "Standup", "Dentist"]);
    await expect(page.locator(".event-time")).toHaveText(["All day", "10:00 AM", "2:00 PM"]);
    await expect(page.locator(".calendar-refresh")).toBeVisible();
  });

  test('"+" turns an event into a task, once', async ({ page }) => {
    await openNewTab(page, {
      ...savedState({ tasks: ["Existing"] }),
      ...calendarCache({ outlook: [event("o1", "Dentist", "14:00", "16:00")] }),
    });

    const add = page.getByRole("button", { name: 'Add "Dentist" to today\'s list' });
    await add.click();
    expect(await taskTexts(page)).toEqual(["Existing", "Dentist"]);

    const added = page.getByRole("button", { name: '"Dentist" is on today\'s list' });
    await expect(added).toBeDisabled();
    await expect(added).toHaveText("✓");

    // Removing the task brings the "+" back.
    const row = await taskRow(page, "Dentist");
    await row.hover();
    await row.getByRole("button", { name: /Remove/ }).click();
    await expect(page.getByRole("button", { name: 'Add "Dentist" to today\'s list' })).toBeEnabled();
  });

  test("fetches Outlook with the saved token and shows the result", async ({ page, context }) => {
    const requests = [];
    await context.route("https://graph.microsoft.com/**", async (route) => {
      requests.push(route.request());
      await route.fulfill({
        json: {
          value: [
            {
              id: "abc",
              subject: "Team sync",
              isAllDay: false,
              isCancelled: false,
              webLink: "https://outlook.live.com/calendar/item/abc",
              responseStatus: { response: "accepted" },
              // Graph's format when asked for UTC: no offset, 7-digit fraction. 19:00 UTC = 2 PM EST.
              start: { dateTime: "2026-12-12T19:00:00.0000000", timeZone: "UTC" },
              end: { dateTime: "2026-12-12T20:00:00.0000000", timeZone: "UTC" },
            },
          ],
        },
      });
    });

    await openNewTab(page, {
      todayTabOutlookAuth: { accessToken: "test-token", refreshToken: "r", expiresAt: NOW.getTime() + 3_600_000 },
      // Connected, but fetched long ago: the page should refetch straight away.
      todayTabCalendar: { outlook: { connected: true, date: TODAY, fetchedAt: 0, events: [] } },
    });

    await expect(page.locator(".event-title")).toHaveText(["Team sync"]);
    await expect(page.locator(".event-time")).toHaveText(["2:00 PM"]);
    await expect(page.locator(".event-title")).toHaveAttribute("href", "https://outlook.live.com/calendar/item/abc");

    const request = requests[0];
    expect(request.headers()["authorization"]).toBe("Bearer test-token");
    expect(request.headers()["prefer"]).toBe('outlook.timezone="UTC"');
    const url = new URL(request.url());
    expect(url.pathname).toBe("/v1.0/me/calendarView");
    expect(url.searchParams.get("startDateTime")).toBe(at("00:00").toISOString());

    // The refresh button fetches again right away, even though the cache is now fresh.
    const before = requests.length;
    await page.locator(".calendar-refresh").click();
    await expect.poll(() => requests.length).toBeGreaterThan(before);
  });
});

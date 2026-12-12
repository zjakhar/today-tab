import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/calendar.js";

// Local times on 12 Dec 2026, so the tests pass in any time zone.
const at = (h, m = 0, s = 0) => new Date(2026, 11, 12, h, m, s);
const iso = (h, m = 0) => at(h, m).toISOString();

const timed = (id, startH, endH, extra = {}) => ({
  id,
  status: "confirmed",
  summary: `Event ${id}`,
  htmlLink: `https://www.google.com/calendar/event?eid=${id}`,
  start: { dateTime: iso(startH) },
  end: { dateTime: iso(endH) },
  ...extra,
});

test("dayRange covers exactly one local day", () => {
  const { timeMin, timeMax } = C.dayRange(at(15));
  assert.equal(new Date(timeMin).getTime(), at(0).getTime());
  assert.equal(new Date(timeMax).getTime(), new Date(2026, 11, 13).getTime());
});

test("parseGoogleEvents drops cancelled, declined and broken events", () => {
  const events = C.parseGoogleEvents({
    items: [
      timed("keep", 9, 10),
      timed("cancelled", 9, 10, { status: "cancelled" }),
      timed("declined", 9, 10, { attendees: [{ self: true, responseStatus: "declined" }] }),
      timed("someone-else-declined", 9, 10, { attendees: [{ responseStatus: "declined" }] }),
      timed("bad-date", 9, 10, { start: { dateTime: "not a date" } }),
      { id: "no-start", status: "confirmed" },
    ],
  });
  assert.deepEqual(events.map((e) => e.id), ["keep", "someone-else-declined"]);
});

test("parseGoogleEvents handles all-day events, missing titles and bad links", () => {
  const [allDay, untitled] = C.parseGoogleEvents({
    items: [
      { id: "a", summary: "Holiday", start: { date: "2026-12-12" }, end: { date: "2026-12-13" } },
      timed("b", 9, 10, { summary: "   ", htmlLink: "javascript:alert(1)" }),
    ],
  });
  assert.equal(allDay.allDay, true);
  assert.equal(allDay.start, "2026-12-12");
  assert.equal(untitled.title, "(No title)");
  assert.equal(untitled.link, null);
});

test("parseGoogleEvents survives a missing or malformed response", () => {
  assert.deepEqual(C.parseGoogleEvents(undefined), []);
  assert.deepEqual(C.parseGoogleEvents({ items: "nope" }), []);
});

test("upcoming puts all-day first, hides ended events, sorts by start", () => {
  const events = C.parseGoogleEvents({
    items: [
      timed("later", 16, 17),
      timed("over", 8, 9),
      timed("now", 13, 15),
      { id: "allday", start: { date: "2026-12-12" }, end: { date: "2026-12-13" } },
    ],
  });
  assert.deepEqual(C.upcoming(events, at(14)).map((e) => e.id), ["allday", "now", "later"]);
});

test("isHappening is true only between start and end", () => {
  const [e] = C.parseGoogleEvents({ items: [timed("x", 13, 14)] });
  assert.equal(C.isHappening(e, at(12, 59)), false);
  assert.equal(C.isHappening(e, at(13, 30)), true);
  assert.equal(C.isHappening(e, at(14)), false);
});

test("isFresh expires after the TTL and at midnight", () => {
  const fetchedAt = at(10).getTime();
  const after = (ms) => new Date(fetchedAt + ms);
  const cache = { date: "2026-12-12", fetchedAt, events: [] };
  assert.equal(C.CACHE_TTL_MS, 60_000);
  assert.equal(C.isFresh(cache, after(30_000)), true);
  assert.equal(C.isFresh(cache, after(C.CACHE_TTL_MS)), false);
  assert.equal(C.isFresh(cache, after(-5_000)), false); // clock went backwards: refetch
  assert.equal(C.isFresh({ ...cache, fetchedAt: at(23, 59, 30).getTime() }, new Date(2026, 11, 13, 0, 0, 10)), false);
  assert.equal(C.isFresh(undefined, at(10)), false);
});

// ---- Outlook (Microsoft Graph calendarView, requested in UTC) ----

const utc = (h, m = 0) => at(h, m).toISOString().replace("Z", "").replace(/\.\d+$/, ".0000000");

const outlookEvent = (id, startH, endH, extra = {}) => ({
  id,
  subject: `Meeting ${id}`,
  isAllDay: false,
  isCancelled: false,
  webLink: `https://outlook.live.com/calendar/item/${id}`,
  responseStatus: { response: "accepted" },
  start: { dateTime: utc(startH), timeZone: "UTC" },
  end: { dateTime: utc(endH), timeZone: "UTC" },
  ...extra,
});

test("parseOutlookEvents reads Graph's UTC times correctly", () => {
  const [e] = C.parseOutlookEvents({ value: [outlookEvent("x", 14, 16)] });
  assert.equal(e.start, at(14).getTime());
  assert.equal(e.end, at(16).getTime());
  assert.equal(e.title, "Meeting x");
  assert.equal(C.isHappening(e, at(15)), true);
});

test("parseOutlookEvents drops cancelled, declined and broken events", () => {
  const events = C.parseOutlookEvents({
    value: [
      outlookEvent("keep", 9, 10),
      outlookEvent("not-responded", 9, 10, { responseStatus: { response: "notResponded" } }),
      outlookEvent("cancelled", 9, 10, { isCancelled: true }),
      outlookEvent("declined", 9, 10, { responseStatus: { response: "declined" } }),
      outlookEvent("bad-date", 9, 10, { start: { dateTime: "nope", timeZone: "UTC" } }),
      { id: "no-start" },
    ],
  });
  assert.deepEqual(events.map((e) => e.id), ["keep", "not-responded"]);
});

test("parseOutlookEvents handles all-day events and bad links", () => {
  const [allDay] = C.parseOutlookEvents({
    value: [
      outlookEvent("a", 0, 0, {
        isAllDay: true,
        webLink: "javascript:alert(1)",
        start: { dateTime: "2026-12-12T00:00:00.0000000", timeZone: "UTC" },
        end: { dateTime: "2026-12-13T00:00:00.0000000", timeZone: "UTC" },
      }),
    ],
  });
  assert.equal(allDay.start, "2026-12-12");
  assert.equal(allDay.end, "2026-12-13");
  assert.equal(allDay.link, null);
  assert.deepEqual(C.parseOutlookEvents({ value: "nope" }), []);
});

test("upcoming merges both calendars and skips all-day events from other days", () => {
  const google = C.parseGoogleEvents({ items: [timed("g-later", 17, 18)] });
  const outlook = C.parseOutlookEvents({
    value: [
      outlookEvent("o-2pm", 14, 16),
      outlookEvent("o-yesterday", 0, 0, {
        isAllDay: true,
        start: { dateTime: "2026-12-11T00:00:00.0000000", timeZone: "UTC" },
        end: { dateTime: "2026-12-12T00:00:00.0000000", timeZone: "UTC" },
      }),
    ],
  });
  assert.deepEqual(C.upcoming([...google, ...outlook], at(10)).map((e) => e.id), ["o-2pm", "g-later"]);
});

import { test } from "node:test";
import assert from "node:assert/strict";
import * as C from "../src/calendar.js";

// Local times on 12 Dec 2026, so the tests pass in any time zone.
const at = (h, m = 0) => new Date(2026, 11, 12, h, m);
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

test("parseEvents drops cancelled, declined and broken events", () => {
  const events = C.parseEvents({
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

test("parseEvents handles all-day events, missing titles and bad links", () => {
  const [allDay, untitled] = C.parseEvents({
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

test("parseEvents survives a missing or malformed response", () => {
  assert.deepEqual(C.parseEvents(undefined), []);
  assert.deepEqual(C.parseEvents({ items: "nope" }), []);
});

test("upcoming puts all-day first, hides ended events, sorts by start", () => {
  const events = C.parseEvents({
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
  const [e] = C.parseEvents({ items: [timed("x", 13, 14)] });
  assert.equal(C.isHappening(e, at(12, 59)), false);
  assert.equal(C.isHappening(e, at(13, 30)), true);
  assert.equal(C.isHappening(e, at(14)), false);
});

test("isFresh expires after the TTL and at midnight", () => {
  const cache = { date: "2026-12-12", fetchedAt: at(10).getTime(), events: [] };
  assert.equal(C.isFresh(cache, at(10, 5)), true);
  assert.equal(C.isFresh(cache, at(10, 11)), false);
  assert.equal(C.isFresh({ ...cache, fetchedAt: at(23, 58).getTime() }, new Date(2026, 11, 13, 0, 1)), false);
  assert.equal(C.isFresh(undefined, at(10)), false);
});

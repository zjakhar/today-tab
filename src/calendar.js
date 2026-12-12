// Pure calendar logic: turn a Google Calendar API response into the events we show.
// No chrome.* or fetch here; see gcal.js for that.

import { dateKey } from "./logic.js";

export const CACHE_TTL_MS = 10 * 60 * 1000;

/** ISO bounds of the local calendar day containing `now`, for the API's timeMin/timeMax. */
export function dayRange(now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  return { timeMin: start.toISOString(), timeMax: end.toISOString() };
}

/** Only https links are kept, so a crafted event can't smuggle in a javascript: URL. */
export function safeLink(url) {
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

function declinedBySelf(item) {
  return (item.attendees ?? []).some((a) => a.self && a.responseStatus === "declined");
}

/** Events list response → plain events: { id, title, allDay, start, end, link }. */
export function parseEvents(response) {
  const items = Array.isArray(response?.items) ? response.items : [];
  return items
    .filter((item) => item.status !== "cancelled" && item.start && !declinedBySelf(item))
    .map((item) => {
      const allDay = Boolean(item.start.date);
      return {
        id: String(item.id),
        title: typeof item.summary === "string" && item.summary.trim() ? item.summary.trim() : "(No title)",
        allDay,
        // All-day events keep their date keys; timed events become epoch milliseconds.
        start: allDay ? item.start.date : Date.parse(item.start.dateTime),
        end: allDay ? item.end?.date ?? item.start.date : Date.parse(item.end?.dateTime ?? item.start.dateTime),
        link: safeLink(item.htmlLink),
      };
    })
    .filter((e) => e.allDay || Number.isFinite(e.start));
}

/** What's left of today: all-day events first, then timed events that haven't ended, by start time. */
export function upcoming(events, now = new Date()) {
  const ms = now.getTime();
  const allDay = events.filter((e) => e.allDay);
  const timed = events
    .filter((e) => !e.allDay && e.end > ms)
    .sort((a, b) => a.start - b.start);
  return [...allDay, ...timed];
}

export function isHappening(event, now = new Date()) {
  return !event.allDay && event.start <= now.getTime() && now.getTime() < event.end;
}

/** A cache is usable without refetching if it's from today and less than CACHE_TTL_MS old. */
export function isFresh(cache, now = new Date()) {
  if (!cache || !Array.isArray(cache.events) || cache.date !== dateKey(now)) return false;
  const age = now.getTime() - cache.fetchedAt;
  return age >= 0 && age < CACHE_TTL_MS;
}

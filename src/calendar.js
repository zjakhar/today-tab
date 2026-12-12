// Pure calendar logic: turn Google Calendar and Outlook API responses into one shape of event,
// { id, title, allDay, start, end, link }, and decide what to show.
// No chrome.* or fetch here; see gcal.js and outlook.js for that.

import { dateKey } from "./logic.js";

// Short on purpose: every new tab draws from the cache instantly, then refetches in the
// background if it's older than this, so new events show up on the next tab you open.
export const CACHE_TTL_MS = 60 * 1000;

/** Thrown by a provider when it has no usable token: the user needs to (re)connect. */
export class AuthError extends Error {}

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

/** Google Calendar events list response → plain events. */
export function parseGoogleEvents(response) {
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

// Graph returns times like "2026-12-12T14:00:00.0000000" with the zone given separately.
// We ask for UTC, so trim the 7-digit fraction (not valid ISO) and mark it as UTC.
function parseGraphUtc(value) {
  if (typeof value !== "string") return NaN;
  return Date.parse(value.replace(/\.\d+$/, "") + "Z");
}

/** Microsoft Graph calendarView response (requested in UTC) → plain events. */
export function parseOutlookEvents(response) {
  const items = Array.isArray(response?.value) ? response.value : [];
  return items
    .filter(
      (item) =>
        !item.isCancelled &&
        typeof item.start?.dateTime === "string" &&
        item.responseStatus?.response !== "declined"
    )
    .map((item) => {
      const allDay = Boolean(item.isAllDay);
      const endTime = item.end?.dateTime ?? item.start.dateTime;
      return {
        id: String(item.id),
        title: typeof item.subject === "string" && item.subject.trim() ? item.subject.trim() : "(No title)",
        allDay,
        // All-day events are midnight-to-midnight dates; keep just the date part.
        start: allDay ? item.start.dateTime.slice(0, 10) : parseGraphUtc(item.start.dateTime),
        end: allDay ? endTime.slice(0, 10) : parseGraphUtc(endTime),
        link: safeLink(item.webLink),
      };
    })
    .filter((e) => (e.allDay ? DATE_KEY.test(e.start) : Number.isFinite(e.start)));
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * What's left of today, from any number of calendars: all-day events covering today first,
 * then timed events that haven't ended, by start time. All-day end dates are exclusive.
 */
export function upcoming(events, now = new Date()) {
  const ms = now.getTime();
  const today = dateKey(now);
  const allDay = events.filter((e) => e.allDay && e.start <= today && today < e.end);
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

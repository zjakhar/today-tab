// Focus timer: pure helpers shared by the pages and the background service worker.
// No JSON imports here, so the service worker can load this file anywhere.
//
// How a session flows:
//   1. A page starts one: it saves { id, taskId, text, minutes, endsAt } as `focus` in
//      chrome.storage.local and sets a chrome.alarms alarm for endsAt.
//   2. The alarm fires in the service worker (even with no tab open). It shows a notification and
//      moves the session to the `focusDone` list in chrome.storage.local.
//   3. The next page that sees `focusDone` credits it to today's state (bonus XP), by session id,
//      so two open tabs can't count the same session twice.
// Timer state stays in chrome.storage.local: it belongs to this computer, not every synced one.

export const ALARM = "focus";
export const LOCAL_KEY = "focus";
export const DONE_KEY = "focusDone";
const ID = /^[a-z0-9]{1,12}$/;
const DONE_MAX = 20;

/** The local calendar date (YYYY-MM-DD) of a timestamp. */
export function localDate(ms) {
  const d = new Date(ms);
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** A new session for a task. */
export function startSession({ id, taskId = null, text = "", minutes, now }) {
  return { id, taskId, text: String(text).slice(0, 200), minutes, endsAt: now + minutes * 60_000 };
}

export function isValidSession(s) {
  return (
    s !== null && typeof s === "object" && typeof s.id === "string" && ID.test(s.id) &&
    Number.isInteger(s.minutes) && s.minutes > 0 && s.minutes <= 180 &&
    Number.isFinite(s.endsAt) && typeof s.text === "string"
  );
}

/** Milliseconds left, never below zero. */
export function remaining(session, now) {
  return Math.max(0, session.endsAt - now);
}

/** "24:05" */
export function formatClock(ms) {
  const total = Math.ceil(ms / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * Finish a session: the entry added to `focusDone`, dated by the local day it ended.
 * Keeps the list short: old entries no page picked up are dropped.
 */
export function finishSession(done, session) {
  const entry = { id: session.id, date: localDate(session.endsAt), text: session.text, minutes: session.minutes };
  const list = Array.isArray(done) ? done.filter((e) => e && e.id !== session.id) : [];
  return [...list, entry].slice(-DONE_MAX);
}

/** The notification for a finished session. */
export function notificationFor(session) {
  return {
    title: "Focus session done",
    message: session.text ? `${session.minutes} minutes on "${session.text}". Take a short break.` : `${session.minutes} minutes of focus. Take a short break.`,
  };
}

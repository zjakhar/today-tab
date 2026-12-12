// Calendar section of the new-tab page: shows cached events at once, refreshes in the background.

import * as cal from "./calendar.js";
import * as gcal from "./gcal.js";
import * as storage from "./storage.js";
import { dateKey } from "./logic.js";

const MAX_SHOWN = 5;
const CALENDAR_URL = "https://calendar.google.com/calendar/r/day";

let section;
let body;
let cache; // { connected, date, fetchedAt, events }
let status = "idle"; // idle | loading | needs-connect | error
let errorMessage = "";
let inFlight = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function formatTime(ms) {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function eventRow(event, now) {
  const li = el("li", "event" + (cal.isHappening(event, now) ? " now" : ""));
  const when = event.allDay ? "All day" : cal.isHappening(event, now) ? "Now" : formatTime(event.start);
  li.append(el("span", "event-time", when));

  const title = event.link ? el("a", "event-title", event.title) : el("span", "event-title", event.title);
  if (event.link) title.href = event.link;
  li.append(title);
  return li;
}

function connectButton(label) {
  const button = el("button", "connect", label);
  button.type = "button";
  button.addEventListener("click", () => refresh({ interactive: true }));
  return button;
}

function render() {
  const now = new Date();
  const events = cache?.date === dateKey(now) ? cal.upcoming(cache.events, now) : [];
  const nodes = [];

  if (!gcal.isConfigured()) {
    nodes.push(el("p", "muted", "Calendar isn't set up yet: add your OAuth client ID to manifest.json."));
  } else if (!cache?.connected) {
    if (status === "error") nodes.push(el("p", "muted", errorMessage));
    nodes.push(connectButton(status === "loading" ? "Connecting…" : "Connect Google Calendar"));
  } else if (status === "needs-connect") {
    nodes.push(el("p", "muted", "Google needs you to sign in again."));
    nodes.push(connectButton("Reconnect"));
  } else if (events.length === 0 && status === "loading") {
    nodes.push(el("p", "muted", "Loading…"));
  } else if (events.length === 0 && status === "error") {
    nodes.push(el("p", "muted", `Couldn't load your calendar. ${errorMessage}`));
  } else if (events.length === 0) {
    nodes.push(el("p", "muted", "Nothing else on your calendar today."));
  } else {
    const list = el("ul", "events");
    list.append(...events.slice(0, MAX_SHOWN).map((e) => eventRow(e, now)));
    nodes.push(list);
    if (events.length > MAX_SHOWN) {
      const more = el("a", "more", `+${events.length - MAX_SHOWN} more`);
      more.href = CALENDAR_URL;
      nodes.push(more);
    }
  }

  body.replaceChildren(...nodes);
}

/** Fetch today's events. Only a click may pass interactive: true (it can open Google's consent window). */
function refresh({ interactive = false } = {}) {
  if (inFlight) return inFlight;
  status = "loading";
  render();

  inFlight = (async () => {
    try {
      const now = new Date();
      const response = await gcal.fetchToday({ interactive, now });
      cache = { connected: true, date: dateKey(now), fetchedAt: now.getTime(), events: cal.parseEvents(response) };
      status = "idle";
      await storage.saveCalendar(cache);
    } catch (err) {
      if (err instanceof gcal.AuthError) {
        if (cache?.connected) {
          status = "needs-connect"; // keep the Reconnect button up
        } else if (interactive) {
          status = "error";
          errorMessage = "Google sign-in didn't finish.";
        } else {
          status = "idle"; // never connected: just show the Connect button
        }
      } else {
        status = "error";
        errorMessage = err.message;
      }
    } finally {
      inFlight = null;
      render();
    }
  })();
  return inFlight;
}

/** Re-render (drops events that just ended) and refetch if the cache is stale. */
function tick() {
  render();
  if (gcal.isConfigured() && cache?.connected && status !== "needs-connect" && !cal.isFresh(cache)) {
    refresh();
  }
}

export async function initCalendar(root) {
  if (!gcal.isAvailable()) return; // opened outside the extension: leave the section hidden
  section = root;
  body = root.querySelector(".calendar-body");
  section.hidden = false;

  cache = await storage.loadCalendar();
  tick();

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tick();
  });
  setInterval(tick, 60_000);
}

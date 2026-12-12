// Calendar section of the new-tab page. Merges events from every connected provider,
// shows cached events at once and refreshes each provider in the background.

import * as cal from "./calendar.js";
import * as gcal from "./gcal.js";
import * as outlook from "./outlook.js";
import * as storage from "./storage.js";
import { dateKey } from "./logic.js";

const MAX_SHOWN = 5;

// Each provider: isConfigured() and fetchToday({ interactive, now }) → raw response, plus a parser.
const PROVIDERS = [
  { id: "outlook", name: "Outlook", api: outlook, parse: cal.parseOutlookEvents, url: "https://outlook.live.com/calendar/view/day" },
  { id: "google", name: "Google Calendar", api: gcal, parse: cal.parseGoogleEvents, url: "https://calendar.google.com/calendar/r/day" },
];

let body;
let refreshButton;
// From newtab.js, so this file never touches task state directly:
// { isAdded(eventKey), canAdd(), add(event) }
let taskHooks;
let cache = {}; // { [providerId]: { connected, date, fetchedAt, events } }
const status = {}; // { [providerId]: { state: idle | loading | needs-connect | error, error } }
const inFlight = {};

for (const p of PROVIDERS) status[p.id] = { state: "idle", error: "" };

/** v1.1 stored a single Google cache; now there's one entry per provider. */
function normalizeCache(raw) {
  if (!raw || typeof raw !== "object") return {};
  if ("connected" in raw) return { google: raw };
  const out = {};
  for (const p of PROVIDERS) {
    if (raw[p.id] && Array.isArray(raw[p.id].events)) out[p.id] = raw[p.id];
  }
  return out;
}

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
  const happening = cal.isHappening(event, now);
  const li = el("li", "event" + (happening ? " now" : ""));
  const when = event.allDay ? "All day" : happening ? "Now" : formatTime(event.start);
  li.append(el("span", "event-time", when));

  const title = event.link ? el("a", "event-title", event.title) : el("span", "event-title", event.title);
  if (event.link) title.href = event.link;
  li.append(title, addToListButton(event));
  return li;
}

/** "+" turns the event into a task; "✓" once it's on the list. */
function addToListButton(event) {
  const added = taskHooks.isAdded(event.key);
  const full = !added && !taskHooks.canAdd();
  const label = added
    ? `"${event.title}" is on today's list`
    : full
      ? "Today's list is full"
      : `Add "${event.title}" to today's list`;
  const button = el("button", "event-add" + (added ? " added" : ""), added ? "✓" : "+");
  button.type = "button";
  button.disabled = added || full;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.addEventListener("click", () => taskHooks.add(event));
  return button;
}

function connectButton(provider, label) {
  const button = el("button", "connect", label);
  button.type = "button";
  button.addEventListener("click", () => refresh(provider, { interactive: true }));
  return button;
}

const isConnected = (p) => Boolean(cache[p.id]?.connected);

/** Called by newtab.js whenever tasks change, so "+" / "✓" stay in step. */
export function renderCalendar() {
  if (body) render();
}

function render() {
  const now = new Date();
  const today = dateKey(now);
  const configured = PROVIDERS.filter((p) => p.api.isConfigured());
  const connected = configured.filter(isConnected);
  const nodes = [];

  if (configured.length === 0) {
    nodes.push(el("p", "muted", "No calendar is set up yet: add a client ID in manifest.json or src/config.js."));
  }

  // The merged event list, once at least one calendar is connected.
  if (connected.length > 0) {
    // key = provider + event id: unique across calendars, and what a task stores as eventId.
    const events = cal.upcoming(
      connected.flatMap((p) =>
        cache[p.id].date === today ? cache[p.id].events.map((e) => ({ ...e, key: `${p.id}:${e.id}` })) : []
      ),
      now
    );
    if (events.length > 0) {
      const list = el("ul", "events");
      list.append(...events.slice(0, MAX_SHOWN).map((e) => eventRow(e, now)));
      nodes.push(list);
      if (events.length > MAX_SHOWN) {
        const more = el("a", "more", `+${events.length - MAX_SHOWN} more`);
        more.href = connected[0].url;
        nodes.push(more);
      }
    } else if (connected.some((p) => status[p.id].state === "loading")) {
      nodes.push(el("p", "muted", "Loading…"));
    } else {
      nodes.push(el("p", "muted", "Nothing else on your calendar today."));
    }
  }

  // Per-provider notes and buttons.
  const buttons = el("div", "connects");
  for (const p of configured) {
    const s = status[p.id];
    if (!isConnected(p)) {
      if (s.state === "error") nodes.push(el("p", "muted", `${p.name}: ${s.error}`));
      buttons.append(connectButton(p, s.state === "loading" ? "Connecting…" : `Connect ${p.name}`));
    } else if (s.state === "needs-connect") {
      nodes.push(el("p", "muted", `${p.name} needs you to sign in again.`));
      buttons.append(connectButton(p, `Reconnect ${p.name}`));
    } else if (s.state === "error") {
      nodes.push(el("p", "muted", `Couldn't refresh ${p.name}: ${s.error}`));
    }
  }
  if (buttons.childElementCount > 0) nodes.push(buttons);

  body.replaceChildren(...nodes);

  const loading = connected.some((p) => status[p.id].state === "loading");
  refreshButton.hidden = connected.length === 0;
  refreshButton.disabled = loading;
  refreshButton.classList.toggle("spinning", loading);
}

/** The ↻ button: refetch every connected calendar now, ignoring the cache's age. */
function refreshAll() {
  for (const p of PROVIDERS) {
    if (p.api.isConfigured() && isConnected(p) && status[p.id].state !== "needs-connect") refresh(p);
  }
}

/** Fetch one provider's events. Only a click may pass interactive: true (it can open a sign-in window). */
function refresh(provider, { interactive = false } = {}) {
  if (inFlight[provider.id]) return inFlight[provider.id];
  const s = status[provider.id];
  s.state = "loading";
  render();

  inFlight[provider.id] = (async () => {
    try {
      const now = new Date();
      const response = await provider.api.fetchToday({ interactive, now });
      cache[provider.id] = {
        connected: true,
        date: dateKey(now),
        fetchedAt: now.getTime(),
        events: provider.parse(response),
      };
      s.state = "idle";
      await storage.saveCalendar(cache);
    } catch (err) {
      console.warn(`[Daily Safar] ${provider.name}:`, err);
      if (err instanceof cal.AuthError) {
        if (isConnected(provider)) {
          s.state = "needs-connect"; // keep the Reconnect button up
        } else if (interactive) {
          s.state = "error";
          s.error = "sign-in didn't finish.";
        } else {
          s.state = "idle"; // never connected: just show the Connect button
        }
      } else {
        s.state = "error";
        s.error = err.message;
      }
    } finally {
      delete inFlight[provider.id];
      render();
    }
  })();
  return inFlight[provider.id];
}

/**
 * Re-render (drops events that just ended) and refetch any connected provider whose cache is stale.
 * Reads the shared cache first, so a fetch done in another tab counts here too; hidden tabs never
 * fetch, so a dozen open tabs don't each call the APIs every minute.
 */
async function tick() {
  const stored = normalizeCache(await storage.loadCalendar());
  for (const [id, entry] of Object.entries(stored)) {
    if (!cache[id] || (entry.fetchedAt ?? 0) >= (cache[id].fetchedAt ?? 0)) cache[id] = entry; // keep the newer
  }
  render();
  if (document.hidden) return;
  for (const p of PROVIDERS) {
    if (p.api.isConfigured() && isConnected(p) && status[p.id].state !== "needs-connect" && !cal.isFresh(cache[p.id])) {
      refresh(p);
    }
  }
}

export async function initCalendar(root, hooks) {
  if (typeof chrome === "undefined" || !chrome.identity) return; // outside the extension: stay hidden
  taskHooks = hooks;
  body = root.querySelector(".calendar-body");
  refreshButton = root.querySelector(".calendar-refresh");
  refreshButton.addEventListener("click", refreshAll);
  root.hidden = false;

  await tick();

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) tick();
  });
  setInterval(tick, 60_000);
}

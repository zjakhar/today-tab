// The only file that talks to Google: gets an OAuth token from Chrome and fetches today's events.

import { dayRange } from "./calendar.js";

const EVENTS_URL = "https://www.googleapis.com/calendar/v3/calendars/primary/events";

/** Thrown when we have no usable token: the user needs to (re)connect. */
export class AuthError extends Error {}

export function isAvailable() {
  return typeof chrome !== "undefined" && Boolean(chrome.identity?.getAuthToken);
}

/** False until a real OAuth client ID replaces the placeholder in manifest.json. */
export function isConfigured() {
  const id = chrome.runtime.getManifest().oauth2?.client_id ?? "";
  return id.length > 0 && !id.startsWith("REPLACE_ME");
}

/**
 * interactive: false → fails silently unless the user already granted access.
 * interactive: true  → may open Google's consent window. Only call it from a click.
 */
async function getToken(interactive) {
  try {
    const result = await chrome.identity.getAuthToken({ interactive });
    const token = typeof result === "string" ? result : result?.token;
    if (!token) throw new Error("no token returned");
    return token;
  } catch (err) {
    throw new AuthError(err.message);
  }
}

function request(token, now) {
  const params = new URLSearchParams({
    ...dayRange(now),
    singleEvents: "true", // expand recurring events into individual instances
    orderBy: "startTime",
    maxResults: "50",
  });
  return fetch(`${EVENTS_URL}?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
}

/** Today's raw events response from the user's primary calendar. */
export async function fetchToday({ interactive = false, now = new Date() } = {}) {
  let token = await getToken(interactive);
  let res = await request(token, now);

  // Chrome caches tokens; a 401 means it handed us an expired or revoked one. Drop it and retry once.
  if (res.status === 401) {
    await chrome.identity.removeCachedAuthToken({ token });
    token = await getToken(false);
    res = await request(token, now);
    if (res.status === 401) throw new AuthError("token rejected");
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error?.message ?? `Calendar API returned ${res.status}`);
  }
  return res.json();
}

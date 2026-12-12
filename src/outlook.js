// The only file that talks to Microsoft: signs in with OAuth 2.0 + PKCE through
// chrome.identity.launchWebAuthFlow, keeps tokens fresh, and fetches today's Outlook events.

import { AuthError, dayRange } from "./calendar.js";
import { OUTLOOK_CLIENT_ID } from "./config.js";
import * as storage from "./storage.js";

const AUTHORITY = "https://login.microsoftonline.com/consumers/oauth2/v2.0"; // personal accounts
const SCOPES = "Calendars.Read offline_access";
const CALENDAR_VIEW_URL = "https://graph.microsoft.com/v1.0/me/calendarView";
const EXPIRY_MARGIN_MS = 60_000;

export function isConfigured() {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(OUTLOOK_CLIENT_ID);
}

// ---- Pure helpers (unit-tested) ----

export function base64Url(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomString(byteLength = 32) {
  return base64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

/** PKCE S256: the challenge is base64url(sha256(verifier)). */
export async function pkceChallenge(verifier) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64Url(new Uint8Array(digest));
}

export function buildAuthUrl({ clientId, redirectUri, challenge, state }) {
  const params = new URLSearchParams({
    client_id: clientId,
    response_type: "code",
    redirect_uri: redirectUri,
    response_mode: "query",
    scope: SCOPES,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    prompt: "select_account",
  });
  return `${AUTHORITY}/authorize?${params}`;
}

/** Pull the auth code out of the redirect URL, checking state so a forged redirect is rejected. */
export function parseRedirect(responseUrl, expectedState) {
  const params = new URL(responseUrl).searchParams;
  if (params.get("error")) throw new AuthError(params.get("error_description") ?? params.get("error"));
  if (params.get("state") !== expectedState) throw new AuthError("Sign-in response didn't match the request.");
  const code = params.get("code");
  if (!code) throw new AuthError("Sign-in returned no code.");
  return code;
}

export function isTokenFresh(auth, now = Date.now()) {
  return Boolean(auth?.accessToken) && auth.expiresAt - EXPIRY_MARGIN_MS > now;
}

/** Token endpoint response → what we store. Microsoft rotates refresh tokens, so keep the newest. */
export function toAuth(tokens, now = Date.now(), previousRefreshToken = null) {
  return {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token ?? previousRefreshToken,
    expiresAt: now + Number(tokens.expires_in) * 1000,
  };
}

// ---- Network and chrome.* ----

async function tokenRequest(params) {
  const res = await fetch(`${AUTHORITY}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: OUTLOOK_CLIENT_ID, scope: SCOPES, ...params }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Microsoft's descriptions carry an AADSTS code on the first line: keep it, it's what to search for.
    const message = body.error_description?.split(/\r?\n/)[0] ?? `Microsoft sign-in returned ${res.status}`;
    if (body.error === "invalid_grant" || body.error === "interaction_required") throw new AuthError(message);
    throw new Error(message);
  }
  return body;
}

async function signIn() {
  const redirectUri = chrome.identity.getRedirectURL(); // https://<extension-id>.chromiumapp.org/
  const verifier = randomString(48);
  const state = randomString(16);
  const url = buildAuthUrl({
    clientId: OUTLOOK_CLIENT_ID,
    redirectUri,
    challenge: await pkceChallenge(verifier),
    state,
  });

  let responseUrl;
  try {
    responseUrl = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
  } catch (err) {
    throw new AuthError(err.message); // window closed, or sign-in failed
  }

  const code = parseRedirect(responseUrl, state);
  const tokens = await tokenRequest({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    code_verifier: verifier,
  });
  return toAuth(tokens);
}

async function getAccessToken(interactive) {
  let auth = await storage.loadOutlookAuth();
  if (isTokenFresh(auth)) return auth.accessToken;

  if (auth?.refreshToken) {
    try {
      const tokens = await tokenRequest({ grant_type: "refresh_token", refresh_token: auth.refreshToken });
      auth = toAuth(tokens, Date.now(), auth.refreshToken);
      await storage.saveOutlookAuth(auth);
      return auth.accessToken;
    } catch (err) {
      if (!(err instanceof AuthError)) throw err; // network trouble: keep the refresh token, try later
      await storage.saveOutlookAuth(null); // refresh token expired or revoked
    }
  }

  if (!interactive) throw new AuthError("Outlook sign-in needed.");
  auth = await signIn();
  await storage.saveOutlookAuth(auth);
  return auth.accessToken;
}

function request(token, now) {
  const { timeMin, timeMax } = dayRange(now);
  const params = new URLSearchParams({
    startDateTime: timeMin,
    endDateTime: timeMax,
    $select: "id,subject,start,end,isAllDay,isCancelled,webLink,responseStatus",
    $orderby: "start/dateTime",
    $top: "50",
  });
  return fetch(`${CALENDAR_VIEW_URL}?${params}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Prefer: 'outlook.timezone="UTC"', // so parseOutlookEvents can read every time as UTC
    },
  });
}

/** Today's raw calendarView response from the user's default Outlook calendar. */
export async function fetchToday({ interactive = false, now = new Date() } = {}) {
  let res = await request(await getAccessToken(interactive), now);

  if (res.status === 401) {
    // Access token rejected early (revoked, clock skew): force a refresh and retry once.
    const auth = await storage.loadOutlookAuth();
    if (auth) await storage.saveOutlookAuth({ ...auth, expiresAt: 0 });
    res = await request(await getAccessToken(false), now);
    if (res.status === 401) throw new AuthError("Outlook rejected the sign-in.");
  }

  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error?.message ?? `Outlook returned ${res.status}`);
  }
  return res.json();
}

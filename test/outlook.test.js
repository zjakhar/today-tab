import { test } from "node:test";
import assert from "node:assert/strict";
import * as O from "../src/outlook.js";
import { AuthError } from "../src/calendar.js";

test("the configured Outlook client ID is a valid GUID", () => {
  assert.equal(O.isConfigured(), true);
});

test("pkceChallenge matches the RFC 7636 example", async () => {
  // Appendix B of RFC 7636.
  const challenge = await O.pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk");
  assert.equal(challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
});

test("randomString is URL-safe and differs each call", () => {
  const a = O.randomString(48);
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.notEqual(a, O.randomString(48));
});

test("buildAuthUrl asks for a code with PKCE and the right scopes", () => {
  const url = new URL(
    O.buildAuthUrl({ clientId: "id", redirectUri: "https://x.chromiumapp.org/", challenge: "ch", state: "st" })
  );
  assert.equal(url.origin + url.pathname, "https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize");
  const p = url.searchParams;
  assert.equal(p.get("response_type"), "code");
  assert.equal(p.get("code_challenge_method"), "S256");
  assert.equal(p.get("scope"), "Calendars.Read offline_access");
  assert.equal(p.get("redirect_uri"), "https://x.chromiumapp.org/");
});

test("parseRedirect returns the code and rejects errors or a wrong state", () => {
  const base = "https://x.chromiumapp.org/";
  assert.equal(O.parseRedirect(`${base}?code=abc&state=st`, "st"), "abc");
  assert.throws(() => O.parseRedirect(`${base}?code=abc&state=evil`, "st"), AuthError);
  assert.throws(() => O.parseRedirect(`${base}?error=access_denied&state=st`, "st"), AuthError);
  assert.throws(() => O.parseRedirect(`${base}?state=st`, "st"), AuthError);
});

test("tokens count as stale a minute before they expire", () => {
  const auth = O.toAuth({ access_token: "a", refresh_token: "r", expires_in: 3600 }, 0);
  assert.equal(auth.expiresAt, 3_600_000);
  assert.equal(O.isTokenFresh(auth, 3_500_000), true);
  assert.equal(O.isTokenFresh(auth, 3_550_000), false);
  assert.equal(O.isTokenFresh(null), false);
});

test("toAuth keeps the old refresh token if Microsoft doesn't send a new one", () => {
  assert.equal(O.toAuth({ access_token: "a", expires_in: 60 }, 0, "old").refreshToken, "old");
  assert.equal(O.toAuth({ access_token: "a", refresh_token: "new", expires_in: 60 }, 0, "old").refreshToken, "new");
});

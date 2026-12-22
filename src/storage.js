// Storage for Daily Safar.
//
// - Task state → chrome.storage.sync, so it follows the user to every computer signed into Chrome
//   (without Chrome sync it simply stays on this device). Sync caps each item at 8 KB (and all
//   items together at 100 KB), so the state is split: "todayTab" = everything small (version, day,
//   game, hero), "todayTabHistory" = { completedDays }, "todayTabTrophies" = { trophies }, and one
//   "todayTabP:<id>" item per project. The rest of the app only ever sees one combined state object.
// - Calendar cache and Outlook tokens → chrome.storage.local. The cache is derived, per-device data;
//   the tokens must never leave this device.
// - Whether to show bookmarks → chrome.storage.local, because Chrome grants that permission per
//   computer. Only the choice is stored, never the bookmarks themselves.
//
// Sync also allows only 120 writes a minute, so saves are batched (see save/flush).
// Outside the extension (page opened from disk while developing) everything uses localStorage.

const STATE_KEY = "todayTab";
const HISTORY_KEY = "todayTabHistory";
const TROPHIES_KEY = "todayTabTrophies";
const PROJECT_PREFIX = "todayTabP:";
const CALENDAR_KEY = "todayTabCalendar";
const OUTLOOK_AUTH_KEY = "todayTabOutlookAuth";
const BOOKMARKS_KEY = "todayTabBookmarks";

export const SYNC_QUOTA_BYTES_PER_ITEM = 8192; // chrome.storage.sync.QUOTA_BYTES_PER_ITEM
export const SYNC_QUOTA_BYTES = 102_400; // chrome.storage.sync.QUOTA_BYTES, all items together

/** Is this sync key part of the task state? */
export const isStateKey = (key) =>
  key === STATE_KEY || key === HISTORY_KEY || key === TROPHIES_KEY || key.startsWith(PROJECT_PREFIX);
export const SAVE_DELAY_MS = 300;
const RETRY_DELAY_MS = 5_000;

const hasChrome = typeof chrome !== "undefined" && Boolean(chrome.storage?.sync);

// ---- Pure helpers (unit-tested) ----

/** One state object → the sync items it's stored as. */
export function toSyncItems(state) {
  const { completedDays, trophies, projects, ...rest } = state;
  const items = { [STATE_KEY]: rest, [HISTORY_KEY]: { completedDays } };
  // Before v5 there were no projects or trophies: don't write empty items for them.
  if (trophies) items[TROPHIES_KEY] = { trophies };
  for (const p of projects ?? []) items[PROJECT_PREFIX + p.id] = p;
  return items;
}

/**
 * Sync items → one state object, or undefined if nothing is stored. Also reads the v1.x
 * storage.local shape, where completedDays sat inside "todayTab".
 */
export function fromSyncItems(items) {
  const main = items?.[STATE_KEY];
  if (!main) return undefined;
  const completedDays = items[HISTORY_KEY]?.completedDays ?? main.completedDays ?? [];
  const state = { ...main, completedDays };
  if (main.version >= 5) {
    state.trophies = items[TROPHIES_KEY]?.trophies ?? [];
    state.projects = Object.entries(items)
      .filter(([key]) => key.startsWith(PROJECT_PREFIX))
      .map(([, p]) => p)
      .sort((a, b) => (a.createdOn ?? "").localeCompare(b.createdOn ?? "") || String(a.id).localeCompare(String(b.id)));
  }
  return state;
}

/** Bytes an item counts against the per-item quota: its key plus its JSON value. */
export function itemSize(key, value) {
  return new TextEncoder().encode(key + JSON.stringify(value)).length;
}

// ---- Device-local keys (calendar cache, Outlook tokens, the bookmarks choice) ----

async function readLocal(key) {
  if (hasChrome) return (await chrome.storage.local.get(key))[key];
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : undefined;
}

async function writeLocal(key, value) {
  if (hasChrome) await chrome.storage.local.set({ [key]: value });
  else localStorage.setItem(key, JSON.stringify(value));
}

export const loadCalendar = () => readLocal(CALENDAR_KEY);
export const saveCalendar = (cache) => writeLocal(CALENDAR_KEY, cache);
export const loadOutlookAuth = () => readLocal(OUTLOOK_AUTH_KEY);
export const saveOutlookAuth = (auth) => writeLocal(OUTLOOK_AUTH_KEY, auth);

/** "on", "off", or undefined while the user hasn't answered the first-visit card. */
export const loadBookmarksChoice = async () => (await readLocal(BOOKMARKS_KEY))?.choice;
export const saveBookmarksChoice = (choice) => writeLocal(BOOKMARKS_KEY, { choice });

/** Call fn() when the bookmarks choice changes, e.g. in Settings in another tab. */
export function onBookmarksChoiceChange(fn) {
  if (!hasChrome) return;
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "local" && BOOKMARKS_KEY in changes) fn();
  });
}

// ---- Synced task state ----

async function readSync() {
  let items = {};
  if (hasChrome) {
    const all = await chrome.storage.sync.get(null);
    for (const [key, value] of Object.entries(all)) if (isStateKey(key)) items[key] = value;
  } else {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (isStateKey(key)) items[key] = JSON.parse(localStorage.getItem(key));
    }
  }
  knownProjectKeys = new Set(Object.keys(items).filter((k) => k.startsWith(PROJECT_PREFIX)));
  return items;
}

// Project items in sync as far as this tab knows, so a save can remove the item of a project that
// was deleted or defeated. Updated on every read and write.
let knownProjectKeys = new Set();

// What we wrote recently, so onChanged can tell our own writes (echoed back to us) from
// changes made in another tab or on another computer.
const recentWrites = [];
const fingerprint = (items) =>
  JSON.stringify(Object.keys(items).filter(isStateKey).sort().map((k) => [k, items[k]]));

// Set once sync holds data from a newer version of the extension. From then on nothing is
// written, so this (older) copy can never overwrite it. See onNewerVersion.
let locked = false;
let onLocked = () => {};

/** Stop all writes, e.g. when the page sees newer data arrive. Drops any batched save. */
export function lock() {
  locked = true;
  pending = null;
  clearTimeout(timer);
  for (const resolve of waiters) resolve();
  waiters = [];
}

/** Call fn() if a save finds newer-version data in sync; saving is then switched off. */
export function onNewerVersion(fn) {
  onLocked = fn;
}

// The newest state version seen in sync: from load() and from every change event. Tracked as it
// arrives, so writes can check it without reading storage first. (Reading first would delay the
// write past pagehide, and a change made just before closing the tab would be lost.)
let newestVersionSeen = 0;
function noteVersion(value) {
  if (typeof value?.version === "number" && value.version > newestVersionSeen) newestVersionSeen = value.version;
}
if (hasChrome) {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === "sync" && STATE_KEY in changes) noteVersion(changes[STATE_KEY].newValue);
  });
}

function writeSync(state) {
  if (locked) return Promise.resolve();
  // Never overwrite data from a newer version of the extension (another computer may run one).
  if (newestVersionSeen > state.version) {
    lock();
    onLocked();
    return Promise.resolve();
  }
  const items = toSyncItems(state);
  recentWrites.push(fingerprint(items));
  if (recentWrites.length > 5) recentWrites.shift();
  const stale = [...knownProjectKeys].filter((k) => !(k in items));
  knownProjectKeys = new Set(Object.keys(items).filter((k) => k.startsWith(PROJECT_PREFIX)));
  if (hasChrome) {
    // Start both calls right away, without waiting on either: this can run in pagehide, and a call
    // made after an await may never be sent once the page is gone.
    const writes = [chrome.storage.sync.set(items)];
    if (stale.length) writes.push(chrome.storage.sync.remove(stale));
    return Promise.all(writes).then(() => {});
  }
  for (const key of stale) localStorage.removeItem(key);
  for (const [key, value] of Object.entries(items)) localStorage.setItem(key, JSON.stringify(value));
  return Promise.resolve();
}

/** The saved state, or undefined on first run. Moves v1.x data out of storage.local once. */
export async function load() {
  const state = fromSyncItems(await readSync());
  noteVersion(state);
  if (state || !hasChrome) return state;

  const old = (await chrome.storage.local.get(STATE_KEY))[STATE_KEY];
  if (!old) return undefined;
  await writeSync(old); // if this throws, the local copy is still there for next time
  await chrome.storage.local.remove(STATE_KEY);
  return old;
}

let pending = null; // newest state not yet written
let timer = null;
let waiters = [];

/**
 * Save the state. Saves within SAVE_DELAY_MS of each other become one write, so fast clicking or
 * a held Alt+↓ can't run into sync's 120-writes-a-minute limit. Resolves once written.
 */
export function save(state) {
  if (locked) return Promise.resolve();
  pending = state;
  clearTimeout(timer);
  timer = setTimeout(flush, SAVE_DELAY_MS);
  return new Promise((resolve) => waiters.push(resolve));
}

/** Write any batched save now. Called when the tab is hidden or closed. */
export async function flush() {
  clearTimeout(timer);
  timer = null;
  if (!pending) return;
  const state = pending;
  const done = waiters;
  pending = null;
  waiters = [];
  try {
    await writeSync(state);
  } catch (err) {
    // Usually a sync quota. Keep the state and try again, unless something newer is queued.
    console.warn("[Daily Safar] Saving failed, will retry:", err);
    if (!pending) {
      pending = state;
      timer = setTimeout(flush, RETRY_DELAY_MS);
    }
  }
  for (const resolve of done) resolve();
}

/** Call fn(newState) when the task state changes in another tab or on another computer. */
export function onExternalChange(fn) {
  const handle = async () => {
    if (pending) return; // this tab has unsaved edits: they win, and are written next
    const items = await readSync();
    if (recentWrites.includes(fingerprint(items))) return; // our own write coming back
    const state = fromSyncItems(items);
    if (state) fn(state);
  };

  if (hasChrome) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "sync" && Object.keys(changes).some(isStateKey)) handle();
    });
  } else {
    window.addEventListener("storage", (e) => {
      if (e.key && isStateKey(e.key)) handle();
    });
  }
}

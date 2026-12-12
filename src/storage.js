// Storage for Today Tab.
//
// - Task state → chrome.storage.sync, so it follows the user to every computer signed into Chrome
//   (without Chrome sync it simply stays on this device). It's stored as two items, because sync
//   caps each item at 8 KB: "todayTab" = { version, day } and "todayTabHistory" = { completedDays }.
//   The rest of the app only ever sees the one combined state object.
// - Calendar cache and Outlook tokens → chrome.storage.local. The cache is derived, per-device data;
//   the tokens must never leave this device.
//
// Sync also allows only 120 writes a minute, so saves are batched (see save/flush).
// Outside the extension (page opened from disk while developing) everything uses localStorage.

const STATE_KEY = "todayTab";
const HISTORY_KEY = "todayTabHistory";
const CALENDAR_KEY = "todayTabCalendar";
const OUTLOOK_AUTH_KEY = "todayTabOutlookAuth";

export const SYNC_QUOTA_BYTES_PER_ITEM = 8192; // chrome.storage.sync.QUOTA_BYTES_PER_ITEM
export const SAVE_DELAY_MS = 300;
const RETRY_DELAY_MS = 5_000;

const hasChrome = typeof chrome !== "undefined" && Boolean(chrome.storage?.sync);

// ---- Pure helpers (unit-tested) ----

/** One state object → the sync items it's stored as. */
export function toSyncItems(state) {
  const { completedDays, ...rest } = state;
  return { [STATE_KEY]: rest, [HISTORY_KEY]: { completedDays } };
}

/**
 * Sync items → one state object, or undefined if nothing is stored. Also reads the v1.x
 * storage.local shape, where completedDays sat inside "todayTab".
 */
export function fromSyncItems(items) {
  const main = items?.[STATE_KEY];
  if (!main) return undefined;
  const completedDays = items[HISTORY_KEY]?.completedDays ?? main.completedDays ?? [];
  return { ...main, completedDays };
}

/** Bytes an item counts against the per-item quota: its key plus its JSON value. */
export function itemSize(key, value) {
  return new TextEncoder().encode(key + JSON.stringify(value)).length;
}

// ---- Device-local keys (calendar cache, Outlook tokens) ----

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

// ---- Synced task state ----

async function readSync() {
  if (hasChrome) return chrome.storage.sync.get([STATE_KEY, HISTORY_KEY]);
  const items = {};
  for (const key of [STATE_KEY, HISTORY_KEY]) {
    const raw = localStorage.getItem(key);
    if (raw) items[key] = JSON.parse(raw);
  }
  return items;
}

// What we wrote recently, so onChanged can tell our own writes (echoed back to us) from
// changes made in another tab or on another computer.
const recentWrites = [];
const fingerprint = (items) => JSON.stringify([items[STATE_KEY], items[HISTORY_KEY]]);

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
  if (hasChrome) return chrome.storage.sync.set(items);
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
    console.warn("[Today Tab] Saving failed, will retry:", err);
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
      if (area === "sync" && (STATE_KEY in changes || HISTORY_KEY in changes)) handle();
    });
  } else {
    window.addEventListener("storage", (e) => {
      if (e.key === STATE_KEY || e.key === HISTORY_KEY) handle();
    });
  }
}

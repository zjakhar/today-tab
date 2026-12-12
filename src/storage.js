// Thin wrapper around chrome.storage.local. Falls back to localStorage when the page
// is opened outside the extension (e.g. straight from disk while developing).

const STATE_KEY = "todayTab";
const CALENDAR_KEY = "todayTabCalendar"; // cached events: derived data, kept apart from game state
// Outlook tokens. Only this extension can read chrome.storage.local; never move this to storage.sync.
const OUTLOOK_AUTH_KEY = "todayTabOutlookAuth";
const hasChrome = typeof chrome !== "undefined" && chrome.storage?.local;

async function read(key) {
  if (hasChrome) {
    const result = await chrome.storage.local.get(key);
    return result[key];
  }
  const raw = localStorage.getItem(key);
  return raw ? JSON.parse(raw) : undefined;
}

async function write(key, value) {
  if (hasChrome) {
    await chrome.storage.local.set({ [key]: value });
  } else {
    localStorage.setItem(key, JSON.stringify(value));
  }
}

export const load = () => read(STATE_KEY);
export const save = (state) => write(STATE_KEY, state);
export const loadCalendar = () => read(CALENDAR_KEY);
export const saveCalendar = (cache) => write(CALENDAR_KEY, cache);
export const loadOutlookAuth = () => read(OUTLOOK_AUTH_KEY);
export const saveOutlookAuth = (auth) => write(OUTLOOK_AUTH_KEY, auth);

/** Call fn(newState) when another tab saves the task state. */
export function onExternalChange(fn) {
  if (hasChrome) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[STATE_KEY]) fn(changes[STATE_KEY].newValue);
    });
  } else {
    window.addEventListener("storage", (e) => {
      if (e.key === STATE_KEY && e.newValue) fn(JSON.parse(e.newValue));
    });
  }
}

// Thin wrapper around chrome.storage.local. Falls back to localStorage when the page
// is opened outside the extension (e.g. straight from disk while developing).

const KEY = "todayTab";
const hasChrome = typeof chrome !== "undefined" && chrome.storage?.local;

export async function load() {
  if (hasChrome) {
    const result = await chrome.storage.local.get(KEY);
    return result[KEY];
  }
  const raw = localStorage.getItem(KEY);
  return raw ? JSON.parse(raw) : undefined;
}

export async function save(state) {
  if (hasChrome) {
    await chrome.storage.local.set({ [KEY]: state });
  } else {
    localStorage.setItem(KEY, JSON.stringify(state));
  }
}

/** Call fn(newState) when another tab saves. */
export function onExternalChange(fn) {
  if (hasChrome) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === "local" && changes[KEY]) fn(changes[KEY].newValue);
    });
  } else {
    window.addEventListener("storage", (e) => {
      if (e.key === KEY && e.newValue) fn(JSON.parse(e.newValue));
    });
  }
}

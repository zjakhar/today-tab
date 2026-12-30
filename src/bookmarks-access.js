// Permission to read bookmarks, and the user's choice to show them. "bookmarks" and "favicon" are
// optional permissions: Chrome asks for them only when the user turns the row on, and an update
// that adds them doesn't switch the extension off for anyone.

import * as storage from "./storage.js";

const PERMISSIONS = { permissions: ["bookmarks", "favicon"] };

/** False when the page is opened outside the extension. */
export const isSupported = () => typeof chrome !== "undefined" && Boolean(chrome.permissions);

/** "on": show them. "off": the user said no. "ask": not decided, or the permission was taken away. */
export async function status() {
  if (!isSupported()) return "off";
  const [choice, granted] = await Promise.all([storage.loadBookmarksChoice(), chrome.permissions.contains(PERMISSIONS)]);
  if (choice === "off") return "off";
  return granted ? "on" : "ask";
}

/** Ask Chrome for permission. Call it straight from a click. Resolves to whether it was granted. */
export async function turnOn() {
  const granted = await chrome.permissions.request(PERMISSIONS).catch(() => false);
  if (granted) await storage.saveBookmarksChoice("on");
  return granted;
}

/** Hide them, and give the permission back. */
export async function turnOff() {
  await storage.saveBookmarksChoice("off");
  await chrome.permissions.remove(PERMISSIONS).catch(() => {}); // refused if it isn't optional (tests)
  return true;
}

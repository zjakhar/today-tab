// Background service worker. Its only job: finish focus sessions when their alarm fires, even if
// no Daily Safar page is open. Chrome starts it for the alarm and stops it again soon after, so it
// keeps nothing in memory: everything it needs is in chrome.storage.local (see src/focus.js).

import { ALARM, LOCAL_KEY, DONE_KEY, isValidSession, finishSession, notificationFor } from "./src/focus.js";

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== ALARM) return;
  const { [LOCAL_KEY]: session, [DONE_KEY]: done } = await chrome.storage.local.get([LOCAL_KEY, DONE_KEY]);
  if (!isValidSession(session)) return;
  // Fired well before the end (the system clock moved)? Wait for the real end instead.
  if (session.endsAt - Date.now() > 5_000) return chrome.alarms.create(ALARM, { when: session.endsAt });
  // One write: the session leaves `focus` and joins `focusDone` together. Pages credit the XP.
  await chrome.storage.local.set({ [LOCAL_KEY]: null, [DONE_KEY]: finishSession(done, session) });
  const { title, message } = notificationFor(session);
  chrome.notifications.create(`focus-${session.id}`, { type: "basic", iconUrl: "icons/icon128.png", title, message, priority: 2 });
});

// Clicking the notification opens a new tab, which is Daily Safar.
chrome.notifications.onClicked.addListener((id) => {
  if (!id.startsWith("focus-")) return;
  chrome.notifications.clear(id);
  chrome.tabs.create({});
});

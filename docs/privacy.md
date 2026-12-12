# Daily Safar privacy policy

_Last updated: December 12, 2026_

Daily Safar is a Chrome extension that replaces the new-tab page with your top tasks for the day,
your calendar and a small game built around getting things done. This policy explains what data it
handles, where that data goes, and what it never does.

**The short version:** Daily Safar has no server. It doesn't collect, sell or share your data, and
it contains no analytics or tracking. Your data stays in your browser, in your Google account's
Chrome sync, and with the services you choose to connect.

## What is stored, and where

| Data | Where it's kept |
| --- | --- |
| Your tasks, projects, streak history, XP, level, and your hero, pet or creatures | `chrome.storage.sync`: Chrome keeps it in your browser and syncs it between your own computers through your Google account, like your bookmarks. The developer can't see it. |
| Calendar events for today (a short-lived cache) | `chrome.storage.local`: this computer only. |
| Sign-in tokens for Outlook and your Todoist API token | `chrome.storage.local`: this computer only. They're never synced, and they're sent only to the service they belong to. |
| A running focus timer | `chrome.storage.local`: this computer only. |

Removing the extension deletes the data in `chrome.storage.local`. Data in `chrome.storage.sync` is
removed by Chrome when you remove the extension from every synced computer, or when you clear
Chrome sync data in your Google account.

## Services you can connect

Each one is optional and off until you turn it on. Requests go straight from your browser to the
service; they never pass through any server run by Daily Safar.

- **Google Calendar.** Read-only access (`calendar.events.readonly`) to today's events on your
  primary calendar, to show them on the new tab. Sign-in uses Chrome's own Google sign-in
  (`chrome.identity`).
- **Outlook calendar (Microsoft).** Read-only access (`Calendars.Read`, plus `offline_access` so
  you stay connected) to today's events, through Microsoft Graph.
- **Todoist.** With the API token you paste in Settings: Daily Safar reads your tasks due today or
  overdue and your projects, and marks tasks complete or not complete when you check them off.

Daily Safar's use of information received from Google APIs adheres to the
[Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy),
including the Limited Use requirements. Calendar data is used only to show your events on your new
tab. It isn't transferred to anyone, used for advertising, or read by humans.

## Permissions

- `storage`: to save your tasks and progress.
- `identity`: for Google Calendar and Outlook sign-in.
- `alarms`: to end a focus session on time, even if no tab is open.
- `notifications`: to tell you when a focus session ends.

## What Daily Safar never does

- No analytics, telemetry, ads or tracking.
- No selling or sharing of your data.
- No remote code: everything the extension runs is in the package you install.

## Changes and contact

If this policy changes, the new version will be posted here with a new date. Questions:
[dailysafarext@gmail.com](mailto:dailysafarext@gmail.com).

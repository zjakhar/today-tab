# Today Tab

A Chrome extension that replaces the new-tab page with your **top 3 tasks for today**, a streak
counter, and what's left on your calendar. Built with Manifest V3 and plain JavaScript (no build
step), with unit and end-to-end tests that run in CI.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/today-dark.png">
    <img src="docs/screenshots/today-light.png" alt="Today Tab: Top 3 tasks, Also today, the rest of today's calendar, and a 4-day streak" width="440">
  </picture>
</p>

The long-term plan, turning finished tasks into an RPG-style game, is in [ROADMAP.md](ROADMAP.md).

## Features

- **Top 3 today.** Up to 10 tasks a day; the first 3 are your focus, the rest sit under
  *Also today*. Finish all of the Top 3 to keep your streak going.
- **Priority and category.** Give a task a priority (P1–P3) and a category (Fitness, Learning,
  Social, Money & planning, Health & home) from its menu, or type them as you add it:
  `Run 5k p1 #fitness`. Aliases work too (`#gym`, `#coding`, `#email`…).
- **XP and levels.** Finishing a task earns XP by priority (P1 30, P2 20, P3 10, none 5), plus
  +25 for finishing the Top 3 and +50 / +100 / +300 on reaching a 3-, 7- or 30-day streak. Your
  level and XP bar sit under the date. Unchecking a task takes its XP back, and each night the
  day's XP is banked. XP per category is kept too, for Hero mode's stats.
- **Hero mode (optional).** *Create your hero* next to the XP bar: pick a name, one of five
  classes (Warrior, Scholar, Bard, Sage, Guardian) and a look. Each category raises a stat (Fitness
  → STR, Learning → INT, Social → CHA, Money & planning → WIS, Health & home → VIT), and your class
  starts its stat 2 higher. Checking tasks off shows LitRPG system messages like
  `[Level Up! You are now Level 5]` and `[INT +1]`. The character sheet shows stats, your record
  and 14 titles to unlock; once earned, a title is never taken away.
- **Streak.** Consecutive days with the Top 3 done. Today doesn't break it until the day is over;
  with no streak, the footer reads *Start a streak today*.
- **Drag to reorder.** Grab a task anywhere on its card, or press **Alt+↑ / Alt+↓** while editing.
  Dropping into the first 3 spots moves a task into the Top 3.
- **Unfinished tasks carry over** to the next day, in order. Finished ones are cleared.
- **Today's calendar** from **Outlook** and **Google Calendar**, merged into one list: all-day
  events first, then what hasn't ended yet. **+** turns an event into a task, and the
  **Open calendar ▾** menu jumps to Outlook or Google Calendar.
- **Syncs across computers** through `chrome.storage.sync` when Chrome sync is on.
- **Light and dark** themes that follow your system setting.

<p align="center">
  <img src="docs/screenshots/drag-to-top-3.png" alt="Dragging 'Book dentist appointment' into the Top 3; a green line marks where it will land" width="360">
  &nbsp;
  <img src="docs/screenshots/first-run.png" alt="First run: an empty Top 3, buttons to connect Outlook and Google Calendar, and 'Start a streak today'" width="360">
</p>

<p align="center">
  <img src="docs/screenshots/hero-sheet.png" alt="The character sheet: portrait, Level 3 Scholar, five stats with progress bars, record, and titles with two unlocked" width="600">
</p>

<p align="center">
  <img src="docs/screenshots/system-messages.png" alt="Four system messages in the corner: +30 XP, Level Up, INT +1, Title unlocked: Centurion" width="440">
  <img src="docs/screenshots/hero-create.png" alt="Create your hero: name, class cards, skin tone, hair and hair color, with a live portrait preview" width="300">
</p>

<p align="center">
  <img src="docs/screenshots/task-menu.png" alt="A task's priority and category menu, open below it, with Fitness selected" width="440">
</p>

<p align="center">
  <img src="docs/screenshots/calendar-menu.png" alt="The Open calendar menu, open above the footer, listing Outlook and Google Calendar" width="440">
</p>

## Install (unpacked)

1. Clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the repo folder.
4. Open a new tab. If Chrome asks whether to keep the new-tab page, choose **Keep it**.

After changing code, click the reload icon on the extension's card.

The `key` in `manifest.json` gives the extension the same ID on every computer
(`pmmgcjljfemnhpkjhfankdmeckbbmlck`). The OAuth clients are registered to that ID, and synced data
only matches up between installs that share it.

### Calendar setup

The OAuth clients in this repo are in **testing mode**, so sign-in only works for accounts added as
test users. To use your own:

- **Google Calendar:** in Google Cloud Console, enable the Google Calendar API, set up the OAuth
  consent screen (External, Testing, add yourself as a test user), and create an OAuth client of type
  **Chrome Extension** with the extension ID above. Put its client ID in `manifest.json` →
  `oauth2.client_id`. Scope: `calendar.events.readonly`.
- **Outlook (personal Microsoft accounts):** in Microsoft Entra (a free Azure account gives you a
  tenant), register an app for **Personal Microsoft accounts only**, platform **Single-page
  application**, redirect URI `https://pmmgcjljfemnhpkjhfankdmeckbbmlck.chromiumapp.org/`, with
  delegated **Calendars.Read** and **offline_access**. Put its client ID in `src/config.js`.

Client IDs aren't secrets: every installed copy of an extension can read them. Never put a client
*secret* in the extension.

## Development

Requires Node 24+.

```sh
npm install
npx playwright install chromium   # Playwright's Chromium, which can load unpacked extensions

npm test              # unit tests (node --test)
npm run test:e2e      # end-to-end tests: the real extension in headless Chromium
npm run test:all      # both
npm run screenshots   # regenerate docs/screenshots/ for this README
```

GitHub Actions runs the unit and end-to-end tests on every push to `main` and on pull requests.
A failed run uploads the Playwright report and traces (`npx playwright show-trace <zip>`).

### How the code is laid out

| Path | What it does |
| --- | --- |
| `manifest.json` | Manifest V3: new-tab override, `storage` and `identity` permissions, Google OAuth client, fixed `key` |
| `newtab.html`, `newtab.css` | The page |
| `src/logic.js` | Pure task logic: Top 3, streak, carry-over, priority/category shortcuts, validation, migrations. No DOM, no `chrome.*` |
| `src/hero.js` | Hero mode rules: classes, stats from category XP, titles, system messages. Pure |
| `src/data/hero.json` | Classes, stats, looks and titles. Data, not code |
| `hero.html`, `hero.css`, `src/hero-page.js` | The character sheet and the create/edit form |
| `src/portrait.js` | Draws the hero's portrait as layered SVG |
| `src/popups.js` | LitRPG system messages |
| `src/xp.js` | The XP engine: task and day XP, bonuses, banking, the level curve. Pure, shared by every future skin |
| `src/data/xp-rules.json` | Bonus sizes and the level curve, so they can be tuned without code changes |
| `src/data/task-options.json` | Priorities (with their XP) and categories (with the stat each raises, and aliases). Data, not code |
| `src/calendar.js` | Pure calendar logic: parsing Google and Outlook responses, filtering, sorting, cache freshness |
| `src/storage.js` | `chrome.storage.sync` for tasks (two items, batched writes), `storage.local` for the calendar cache and tokens |
| `src/gcal.js`, `src/outlook.js` | Google sign-in via `chrome.identity.getAuthToken`; Outlook via `launchWebAuthFlow` + OAuth 2.0 PKCE |
| `src/newtab.js`, `src/calendar-view.js` | The UI: render state, turn clicks, drags and keys into logic calls |
| `test/` | Unit tests for the pure modules |
| `e2e/` | Playwright tests; `e2e/fixtures.js` loads the extension with a fixed clock and time zone |

Saved data carries a `version`; `migrate()` in `src/logic.js` upgrades older data on load. Because
data syncs between computers, an older copy of the extension that finds data from a newer version
shows an "update Today Tab" notice and stops saving, so it can never overwrite that data. Keep every
install on the same version.

Game and task rules stay in pure modules with unit tests; the UI and the `chrome.*` calls are thin
layers on top. That's what lets the planned XP engine slot in without touching the UI.

## Privacy

- Tasks and streak history are stored in `chrome.storage.sync`: on your computer, and in your Google
  account if Chrome sync is on.
- Calendar events are fetched straight from Google and Microsoft with read-only access and cached on
  this computer only. Outlook sign-in tokens never leave this computer.
- Nothing is sent anywhere else. There are no analytics.

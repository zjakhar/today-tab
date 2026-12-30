# Daily Safar

*Safar* (سفر) means "journey" in Urdu, Hindi, Arabic, Persian and Turkish: every day is a short
one, three steps at a time.

A Chrome extension that replaces the new-tab page with your **top 3 tasks for today** and what's
left on your calendar, and turns getting them done into a small game: XP and levels, streaks,
projects as bosses, and an optional hero, pet or monster team. Built with Manifest V3 and plain
JavaScript (no build step), with unit and end-to-end tests that run in CI.

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/today-dark.png">
    <img src="docs/screenshots/today-light.png" alt="Daily Safar: the hero badge and XP bar, Top 3 tasks, Also today, boss fights, the rest of today's calendar, and a 4-day streak" width="440">
  </picture>
</p>

How it got here, version by version, is in [ROADMAP.md](ROADMAP.md). The store listing, privacy
policy and landing page are in [`docs/`](docs).

## Features

### Plan the day

- **Top 3 today.** Up to 10 tasks a day; the first 3 are your focus, the rest sit under
  *Also today*. Finish all of the Top 3 to keep your streak going.
- **Priority and category.** From a task's menu, or as you type: `Run 5k p1 #fitness`. Aliases
  work too (`#gym`, `#coding`, `#email`…). Categories: Fitness, Learning, Social, Money & planning,
  Health & home.
- **Drag to reorder**, or **Alt+↑ / Alt+↓** while editing. Dropping into the first 3 spots moves a
  task into the Top 3.
- **Unfinished tasks carry over** to the next day, in order. Finished ones are cleared.
- **Today's calendar** from **Outlook** and **Google Calendar**, merged into one read-only list.
  **+** turns an event into a task.
- **Todoist sync.** Connect with your Todoist API token in Settings. Today's and overdue Todoist
  tasks join your list, and checking one off in either place completes it in both. A task moved to
  another day in Todoist leaves today's list. On the Projects page you can import a Todoist project
  as a project; its tasks become the steps.
- **Your bookmarks.** The bookmarks bar as one line at the top of the page: folders open in place,
  what doesn't fit goes behind **+N**, and **All bookmarks** opens a panel with search and every
  folder. Optional and read-only: Chrome asks for permission only when you turn it on, and the switch
  in Settings gives it back.
- **Focus timer.** Pick a task and 15, 25 or 50 minutes. A notification tells you when it's done,
  even if no tab is open, and each finished session earns +15 XP (up to 4 a day).
- **Syncs across computers** through `chrome.storage.sync` when Chrome sync is on.
- **Light and dark** themes that follow your system setting.

<p align="center">
  <img src="docs/screenshots/focus-running.png" alt="A running focus session: Focusing on Write the case study, 17:34 left, and a Stop button" width="440">
</p>

### Progress

- **XP and levels.** Each finished task earns XP by priority (P1 30, P2 20, P3 10, none 5), plus
  +25 for finishing the Top 3, +50 / +100 / +300 on reaching a 3-, 7- or 30-day streak, and +15 per
  focus session. Unchecking a task takes its XP back; each night the day's XP is banked.
- **Streak.** Consecutive days with the Top 3 done. Today doesn't break it until the day is over.
- **Projects.** Break a project into steps; harder steps (p1–p3) count for more. Put a step on
  today's list with **+ Today**. Finishing a project earns bonus XP (50 + its size). Up to 6 at once,
  25 steps each. A project left untouched for 3 days gets a nudge.

### Modes

Pick one in **Settings**. Switching never loses progress, and each mode keeps its own companion.
Projects are shown in each mode's style.

| Mode | What you get | Projects look like |
| --- | --- | --- |
| **Plain** | Tasks, XP and levels. No characters | Projects with progress bars |
| **Hero** | A LitRPG character: name, one of 5 classes, a look. Each category raises a stat (Fitness → STR, Learning → INT, Social → CHA, Money & planning → WIS, Health & home → VIT). 17 titles to unlock, loot to wear, and system messages like `[Level Up! You are now Level 5]` | **Boss fights**: original monsters with HP. Each step deals damage, and beating one drops loot |
| **Pet** | A companion (3 kinds, 6 colors) that hatches and grows as you level up: egg, baby, young, adult, elder. Its mood follows your streak. It never dies | **Adventures** you go on together |
| **Monster** | A team of original creatures. Pick a starter; it evolves after 1 and 3 bosses. Bosses drop eggs that hatch after 5 more tasks. Up to 6, with nicknames | **Battles** against wild bosses |

<p align="center">
  <img src="docs/screenshots/hero-sheet.png" alt="The character sheet: portrait, Level 3 Scholar, five stats with progress bars, record, titles and loot" width="600">
</p>

<p align="center">
  <img src="docs/screenshots/projects.png" alt="The Projects page: two bosses with HP bars and steps, one of them restless, and a trophy" width="440">
  <img src="docs/screenshots/monsters-dark.png" alt="The Monster team in dark mode: four creatures, the active one highlighted, and an egg about to hatch" width="440">
</p>

<p align="center">
  <img src="docs/screenshots/pet.png" alt="The Pet page: a young Emberkit named Mochi, its mood, and how far it is from growing" width="290">
  <img src="docs/screenshots/plain-projects.png" alt="Plain mode: the new tab with projects shown as progress bars" width="290">
  <img src="docs/screenshots/system-messages.png" alt="System messages: +30 XP, Level Up, INT +1, Title unlocked" width="290">
</p>

## Install

**From the Chrome Web Store:** [Daily Safar on the Chrome Web Store](https://chromewebstore.google.com/detail/daily-safar/ciklpmjhppeglepeemdhlipcpoenhjjj).

**Unpacked (for development):**

1. Clone this repo.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the repo folder.
4. Open a new tab. If Chrome asks whether to keep the new-tab page, choose **Keep it**.

After changing code, click the reload icon on the extension's card.

The `key` in `manifest.json` gives the unpacked extension the same ID on every computer
(`pmmgcjljfemnhpkjhfankdmeckbbmlck`). The OAuth clients are registered to that ID, and synced data
only matches up between installs that share it. The Web Store build leaves the key out, because the
store assigns its own ID (see [Publishing](#publishing)).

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

### Todoist setup

Nothing to register. In Todoist, open **Settings → Integrations → Developer**, copy your API token,
and paste it in Daily Safar's **Settings**. The token is kept in `chrome.storage.local` on that
computer only (never synced) and sent only to `api.todoist.com`. Connect each computer separately.

## Development

Requires Node 24+.

```sh
npm install
npx playwright install chromium   # Playwright's Chromium, which can load unpacked extensions

npm test                # unit tests (node --test)
npm run test:e2e        # end-to-end tests: the real extension in headless Chromium
npm run test:all        # both
npm run screenshots     # regenerate docs/screenshots/ for this README
npm run store-assets    # Web Store screenshots (1280×800) and the demo video, in docs/store/
npm run icons           # render icons/icon.svg to the PNG sizes
npm run package         # build dist/daily-safar-<version>.zip for the Web Store
```

GitHub Actions runs the unit and end-to-end tests on every push to `main` and on pull requests.
A failed run uploads the Playwright report and traces (`npx playwright show-trace <zip>`).

The end-to-end tests never reach real services: calendar data is seeded into storage, and Todoist is
a fake API in memory behind Playwright's request routing. Pages run on a fixed clock
(Dec 12, 2026, 9:00 in New York), except where a test needs `chrome.alarms`, which run on real time.

### How the code is laid out

Rules live in pure modules with no DOM and no `chrome.*`, covered by unit tests. Pages are thin
layers that turn clicks into rule calls. Content (classes, titles, bosses, creatures, wording) is
JSON in `src/data/`, so it can grow without code changes.

| Path | What it does |
| --- | --- |
| `manifest.json` | Manifest V3: new-tab override, background service worker, permissions (`storage`, `identity`, `alarms`, `notifications`; optional: `bookmarks`, `favicon`), Google OAuth client, fixed `key` |
| `background.js` | Service worker: finishes focus sessions when their alarm fires and shows the notification |
| **Rules (pure)** | |
| `src/logic.js` | Every state change: tasks, Top 3, streak, carry-over, projects and steps, companions, Todoist merging, validation, migrations |
| `src/xp.js` | The XP engine: task and day XP, bonuses, banking, the level curve |
| `src/hero.js`, `src/bosses.js`, `src/pet.js`, `src/monsters.js` | Rules for each mode: stats and titles; boss HP, damage and loot; pet stages and mood; creature evolution and eggs |
| `src/focus.js` | Focus sessions: start, countdown, finish. Shared by the page and the service worker |
| `src/themes.js` | How projects are worded and drawn in each mode |
| `src/calendar.js` | Parsing Google and Outlook responses, filtering, sorting, cache freshness |
| `src/bookmarks.js` | Reading Chrome's bookmark tree, search, highlighting, how many fit on the row |
| `src/data/*.json` | Priorities and categories, XP rules, hero classes and titles, bosses and loot, pets, creatures, focus timer settings, per-mode wording |
| **Storage and services** | |
| `src/storage.js` | `chrome.storage.sync` split into several items (one per project) to stay under the 8 KB-per-item quota, with batched writes; `storage.local` for the calendar cache and tokens |
| `src/page-state.js` | Shared page lifecycle: load, migrate, save, follow changes from other tabs, the newer-version lock |
| `src/gcal.js`, `src/outlook.js` | Google sign-in via `chrome.identity.getAuthToken`; Outlook via `launchWebAuthFlow` + OAuth 2.0 PKCE |
| `src/todoist-api.js`, `src/todoist-sync.js` | Todoist API v1 client, and the pull/push loop around the rules in `logic.js` |
| `src/bookmarks-access.js` | The optional bookmarks permission: asking, giving back, and the user's choice |
| **Pages** | |
| `newtab.html`, `src/newtab.js`, `src/calendar-view.js`, `src/focus-timer.js`, `src/bookmarks-view.js` | The new tab |
| `projects.html`, `src/projects-page.js` | Projects (bosses, adventures or battles), trophies, Todoist import |
| `settings.html`, `src/settings-page.js` | Mode picker, bookmarks switch and Todoist connection |
| `hero.html`, `pet.html`, `monsters.html` and their `src/*-page.js` | Each mode's own page |
| `src/portrait.js`, `src/boss-art.js`, `src/creature-art.js` | Original SVG art, drawn in code |
| `src/popups.js` | LitRPG-style system messages |
| **Tests and tools** | |
| `test/` | Unit tests for the pure modules, including a worst-case sync-quota test |
| `e2e/` | Playwright tests; `e2e/fixtures.js` loads the extension with a fixed clock and time zone |
| `scripts/` | Screenshots, store assets, icons, packaging |
| `docs/` | Screenshots, privacy policy, landing page (`index.html`), store listing, money model |

Saved data carries a `version` (now 8); `migrate()` in `src/logic.js` upgrades older data on load.
Because data syncs between computers, an older copy of the extension that finds data from a newer
version shows an "update Daily Safar" notice and stops saving, so it can never overwrite that data.
Keep every install on the same version.

## Publishing

`npm run package` builds the zip to upload. Everything for the store's dashboard (description,
permission justifications, data-use answers) is in [`docs/store/listing.md`](docs/store/listing.md),
with the screenshots and demo video next to it. Still to do, by the account owner:

1. ~~Register as a Chrome Web Store developer (one-time $5 fee).~~ Done.
2. ~~Host `docs/` publicly.~~ Done: GitHub Pages serves it at https://zjakhar.github.io/today-tab/
   (privacy policy: https://zjakhar.github.io/today-tab/privacy.html). Contact: dailysafarext@gmail.com.
3. After the first upload, register the store's extension ID with Google (a new Chrome Extension
   OAuth client) and Microsoft (another redirect URI), as described in the listing notes.

Ideas for paying for it without paywalling the core are in [`docs/monetization.md`](docs/monetization.md).

## Privacy

The full policy is in [`docs/privacy.md`](docs/privacy.md). In short:

- Tasks, projects and progress are stored in `chrome.storage.sync`: on your computer, and in your
  Google account if Chrome sync is on.
- Calendar events are fetched straight from Google and Microsoft with read-only access and cached on
  this computer only. Outlook and Todoist tokens never leave this computer except to go to their
  own service.
- Bookmarks, if you turn them on, are read on each new tab and never saved, synced or sent.
- There's no Daily Safar server, and no analytics.

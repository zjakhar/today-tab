# Daily Safar (formerly Today Tab): Feature Roadmap

A Chrome new-tab extension (Manifest V3) that shows my top 3 tasks for the day and turns finishing them into an RPG-style game.

**Core idea:** one XP engine under the hood, with swappable "skins" on top (Hero, Pet, Monster). Each skin presents the same progress in a different way.

**What makes it different from Habitica and similar apps:** it lives on the new-tab page, so I see it many times a day, and it syncs with Todoist, so I don't enter tasks twice.

---

## v1: MVP (current)

- New-tab override page
- Top 3 tasks for today: add, edit, check off
- Streak counter (consecutive days with all 3 done)
- Link to Google Calendar
- Data saved in `chrome.storage.local`

**Done when:** it works as my new tab. (Originally "a week of daily use"; skipped on 2026-12-12, since the first days of use already drove the v1.1 changes.)

---

## v1.1: Today's calendar (moved up from v5)

Pulled forward after first use: not seeing my day's events was the one thing missing. It has no dependency on the XP engine or skins, so moving it doesn't affect anything later.

- Show the rest of today's events (all-day first, then timed events that haven't ended)
- Sign in with `chrome.identity.getAuthToken`, read-only scope (`calendar.events.readonly`)
- A "Connect Google Calendar" button, so the consent prompt only ever appears when I click it
- Cache events in `chrome.storage.local`; each new tab shows the cache instantly and refetches in the background if it is over 1 minute old. A ↻ button refetches on demand
- Fixed extension ID via `key` in the manifest, so the OAuth client keeps working
- Event filtering and sorting as pure, unit-tested functions; the API call stays in a thin layer that tests can replace
- **More than 3 tasks (added after first use).** Up to 10 tasks a day: the first 3 are the Top 3, the rest show under "Also today". Drag a task by its ⋮⋮ handle to reorder (Alt+↑ / Alt+↓ from the keyboard); dropping into the first 3 positions is how a task joins the Top 3. The streak still counts only the Top 3.
- **Event → task.** A "+" on each calendar event adds its title to today's list (✓ once added; can't be added twice). The task stores the event's `provider:id` as `eventId`.
- **Outlook (added after first use: my real events are in Outlook.com).** Microsoft Graph `calendarView`, signed in with `chrome.identity.launchWebAuthFlow` and OAuth 2.0 + PKCE against an Entra app registration (SPA platform, personal accounts only, `Calendars.Read` + `offline_access`). Outlook and Google events merge into one list.

---

## v1.5: Solid foundation

- [x] Playwright tests that load the unpacked extension in Chromium (add task, complete task, streak logic, midnight rollover), plus drag and drop, Alt+arrows, and the calendar (seeded cache, Outlook via routed Graph responses, event → task). `npm run test:e2e`
- [x] GitHub repo with a README and screenshots (`npm run screenshots` regenerates them)
- [x] GitHub Actions CI that runs the unit and Playwright tests on every push to main and on pull requests (`.github/workflows/ci.yml`)
- [x] Daily reset: unfinished tasks roll over to the next day, in order; finished ones are dropped. Works at midnight in an open tab and on the first open after skipped days
- [x] Switch to `chrome.storage.sync` so data follows me across computers. Stored as two items (tasks, streak history) to stay under the 8 KB per-item quota; saves batched (300 ms) to stay under 120 writes/minute; v1.x local data migrates once. Calendar cache and Outlook tokens stay in `storage.local`

---

## v2: XP engine + Hero mode (LitRPG)

### XP engine (shared by every skin)

- [x] Completing a task gives XP: P1 = 30, P2 = 20, P3 = 10, none = 5. Every task earns XP, not only the Top 3
- [x] Bonus XP for finishing the Top 3 (+25) and for streak milestones (3, 7, 30 days: +50, +100, +300), set in `src/data/xp-rules.json`
- [x] The level curve gets steeper with each level: XP needed = 100 × level^1.5
- [x] The engine is its own module (`src/xp.js`) with no UI code, covered by unit tests
- [x] Today's XP is derived from today's tasks, so unchecking takes it back (no farming); it's banked at midnight. Saved state is version 3
- [x] XP per category is tracked, ready for Hero mode stats
- [x] A level and XP bar under the date, and a "+20 XP" note on checking a task off

### Task priority and category (first step)

- [x] Tasks have a priority (P1–P3, or none) and a category (Fitness/STR, Learning/INT, Social/CHA, Money & planning/WIS, Health & home/VIT), defined in `src/data/task-options.json` with their XP values and stats
- [x] Set from a menu on each task, or typed: `p1`, `#fitness` (aliases such as `#gym`)
- [x] Saved state is version 2, with a v1 → v2 migration. An older install that sees newer synced data stops saving and asks for an update

### Hero mode

- [x] I create a character: name, class and appearance. No separate versions for men and women; every user picks their own look. Optional: without a hero the page stays plain
- [x] Five original classes (Warrior, Scholar, Bard, Sage, Guardian), each starting its stat +2. Classes don't change XP, so progress carries across skins
- [x] **Stats:** each task has a category that raises one stat: 1 + √(category XP ÷ 10)
  - STR: fitness, workouts
  - INT: learning, coding
  - CHA: social, calls, email
  - WIS: money, planning, reviews
  - VIT: health, sleep, chores
- [x] LitRPG-style system pop-ups: `[+30 XP]`, `[Level Up! You are now Level 5]`, `[INT +1]`, `[Title unlocked: …]`
- [x] A character sheet page (`hero.html`) with portrait, level, XP bar, stats, record and titles
- [x] 14 titles for task, level, streak and stat milestones, in `src/data/hero.json`. Saved state is version 4
- [ ] Later: time-based titles such as "Early Riser" (needs each task's completion time)

---

## v3: Projects as bosses

- [x] A **project** is a boss with an HP bar (`projects.html`, plus a "Boss fights" summary on the new tab). Six original boss types, drawn in SVG
- [x] Each **step** (subtask) is a fight. Checking it off deals damage
- [x] Damage scales with how hard the step is: P1 30, P2 20, P3 10, easy 5 (the same numbers as task XP). HP is the total
- [x] Beating the boss gives XP (50 + its HP, into the project's category) plus loot: 8 wearable items for the hero (head, face, neck), boss titles (Giant Slayer, Boss Hunter, Legend), and a trophy
- [x] **+ Today** puts a step on today's list; checking it off there hits the boss and earns task XP too
- [x] Small daily tasks are random weak "encounters" (`[Inbox Imp defeated]`) in Hero mode
- [x] A boss untouched for 3 days is "restless": a red glow and a nudge, never a penalty
- [x] Saved state is version 5. Each project is its own sync item (sync allows 8 KB per item, 100 KB in all), with trophies in another. Limits: 6 active bosses, 25 steps each, 50 trophies kept

---

## v4: More skins

### Pet mode (Tamagotchi-style)

- [x] Raise a pet that grows as I level up: egg → baby (level 2) → young (5) → adult (10) → elder (20). Three original kinds, six colors (`pet.html`)
- [x] Mood comes from the streak: happy when I'm on a roll, content, curious, sleepy after a missed day, "missing you" after a long gap
- [x] Never let the pet die. Keep it forgiving so missing a day doesn't make me quit

### Monster mode

- [x] Collect and raise a team of **original** creatures: six lines of three stages each, original names and SVG art (`monsters.html`), three starters
- [x] Creatures evolve when I finish projects: the active creature evolves after 1 and 3 bosses
- [x] Beating a boss can drop a new creature egg (about every other boss); it hatches after 5 more tasks. Team of up to 6

- [x] The user picks a skin in settings (`settings.html`: Plain, Hero, Pet, Monster) and can switch at any time without losing progress. Each skin keeps its own companion
- [x] Projects are shown in each skin's style (`src/data/themes.json`): plain "Projects" with progress bars, Hero "Boss fights", Pet "adventures", Monster "Battles"
- [x] Saved state is version 6

---

## v5: Integrations

- [x] **Todoist sync:** pull today's tasks and projects (projects map to bosses, subtasks to fights). Completing a task in either place updates both. Connect with a personal API token in Settings (kept in `chrome.storage.local`, never synced). Today's and overdue tasks join the list; a Todoist project imports as a project whose tasks are its steps; check-offs go both ways; a task moved to another day leaves today. State version 8
- [x] **Focus timer:** a Pomodoro timer tied to a task, using `chrome.alarms` and notifications. Finishing a session gives bonus XP (15, ×4 a day). 15, 25 or 50 minutes; a background service worker finishes the session even with no tab open; state version 7

---

## v6: Ship it

- [ ] Publish to the Chrome Web Store (one-time $5 developer fee). Ready to upload: `npm run package` builds the zip (no `key`), and `docs/store/listing.md` has the listing, permission justifications and the steps left for the account owner
- [x] Privacy policy (required, especially once it uses OAuth): `docs/privacy.md` and `docs/privacy.html`, live at https://zjakhar.github.io/today-tab/privacy.html, contact dailysafarext@gmail.com
- [x] **Money model ideas:** the core game stays free. Paid extras could be skin packs, creature packs or cosmetic gear (`docs/monetization.md`)
- [x] Landing page and a short demo video: `docs/index.html`, `docs/store/demo.webm` and five 1280×800 store screenshots (`npm run store-assets`)

---

## v6.1: Bookmarks

Asked for after daily use: Daily Safar replaces Chrome's own new tab, and with it the bookmarks bar.

- [x] The bookmarks bar as one line at the top of the new tab: folders open in place, "+N" for what doesn't fit, icons only in small windows
- [x] "All bookmarks": a side panel with search (names, addresses, folders) and every folder
- [x] `bookmarks` and `favicon` are optional permissions, asked for from a first-visit card or Settings, so an update never switches the extension off. Read-only; nothing about bookmarks is stored except the choice, per computer
- [x] The same in every mode. Opening a bookmark earns no XP: the game rewards tasks

---

## Notes for Claude Code

- Build one version at a time. Finish and commit each version before starting the next
- Keep game logic (XP, levels, stats, boss HP) separate from the UI and covered by unit tests
- Store all game state in one versioned object in `chrome.storage`, with a migration function for when the shape changes
- Keep the design data-driven: classes, stats, titles, creatures and bosses defined in JSON or config, not hard-coded

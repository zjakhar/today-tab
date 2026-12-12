# Today Tab: Feature Roadmap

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

**Done when:** I use it as my new tab every day for a week.

---

## v1.5: Solid foundation

- Playwright tests that load the unpacked extension in Chromium (add task, complete task, streak logic, midnight rollover)
- GitHub repo with a README and screenshots
- GitHub Actions CI that runs the tests on every push
- Daily reset: unfinished tasks roll over to the next day
- Switch to `chrome.storage.sync` so data follows me across computers

---

## v2: XP engine + Hero mode (LitRPG)

### XP engine (shared by every skin)

- Completing a task gives XP. Suggested values: p1 = 30, p2 = 20, p3 = 10, other = 5
- Bonus XP for finishing all 3 for the day and for streak milestones (3, 7, 30 days)
- The level curve gets steeper with each level (for example XP needed = 100 × level^1.5)
- Keep the engine in its own module with no UI code, so every skin can reuse it and it can be unit-tested

### Hero mode

- I create a character: name, class and appearance. No separate versions for men and women; every user picks their own look.
- **Stats:** each task has a category that raises one stat
  - STR: fitness, workouts
  - INT: learning, coding
  - CHA: social, calls, email
  - WIS: money, planning, reviews
  - VIT: health, sleep, chores
- LitRPG-style system pop-ups, e.g. `[Level Up! You are now Level 5]`, `[INT +2]`, `[Title unlocked: Early Riser]`
- A character sheet page with level, XP bar, stats and titles
- Titles and achievements for milestones

---

## v3: Projects as bosses

- A **project** is a boss with an HP bar
- Each **step** (subtask) is a fight. Checking it off deals damage
- Damage scales with how hard the step is (set by me, or by priority)
- Beating the boss gives a big XP reward plus loot (cosmetics, titles, items)
- Small daily tasks are random weak "encounters"
- A boss gets a "rage" warning if it hasn't been touched in X days, as a gentle nudge rather than a penalty

---

## v4: More skins

### Pet mode (Tamagotchi-style)

- Raise a pet that grows and evolves as I level up
- Mood comes from the streak: happy when I'm on a roll, sleepy or sad after missed days
- Never let the pet die. Keep it forgiving so missing a day doesn't make me quit

### Monster mode

- Collect and raise a team of **original** creatures. No Pokémon or other copyrighted designs, names or art; the Web Store will reject it.
- Creatures evolve when I finish projects (beat bosses)
- Beating a boss can drop a new creature egg

The user picks a skin in settings and can switch at any time without losing progress.

---

## v5: Integrations

- **Todoist sync:** pull today's tasks and projects (projects map to bosses, subtasks to fights). Completing a task in either place updates both
- **Google Calendar:** show today's next few events via the `chrome.identity` OAuth flow
- **Focus timer:** a Pomodoro timer tied to a task, using `chrome.alarms` and notifications. Finishing a session gives bonus XP

---

## v6: Ship it

- Publish to the Chrome Web Store (one-time $5 developer fee)
- Privacy policy (required, especially once it uses OAuth)
- **Money model ideas:** the core game stays free. Paid extras could be skin packs, creature packs or cosmetic gear
- Landing page and a short demo video

---

## Notes for Claude Code

- Build one version at a time. Don't start v2 until v1 has been in daily use
- Keep game logic (XP, levels, stats, boss HP) separate from the UI and covered by unit tests
- Store all game state in one versioned object in `chrome.storage`, with a migration function for when the shape changes
- Keep the design data-driven: classes, stats, titles, creatures and bosses defined in JSON or config, not hard-coded

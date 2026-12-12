# Money model

The core stays free: tasks, calendar, Todoist, focus timer, XP, streaks, bosses and every mode.
Nothing that helps you get work done goes behind a paywall, and nothing pay-to-win: paid items are
looks only, and never give XP, stats or damage.

## Paid extras (ideas)

| Pack | What's in it | Fits the data model |
| --- | --- | --- |
| Skin packs | New boss art sets and color themes for the new tab | `bossTypes` in `bosses.json`; a theme file per pack |
| Creature packs | 3–6 new creature lines with their own art | `monsters.json` lines + `creature-art.js` shapes |
| Pet species | New kinds of pet | `pet.json` species |
| Cosmetic gear | Hats, glasses, capes for the hero | `LOOT` in `bosses.json` + `portrait.js` accessories |

Because content is already data-driven, a pack is mostly a JSON file plus art.

## How it could work

- **One-time purchases**, not a subscription: small packs at $2–4, or an "everything" bundle.
- **Payments:** the Chrome Web Store no longer handles payments, so a third-party checkout
  (e.g. Stripe or Lemon Squeezy) with a license key the user pastes in Settings, checked by a tiny
  server. That server is new: the privacy policy would need a section for it.
- **Unlocks sync:** a list of owned pack ids in sync storage, re-checked against the license key now and then.

## Not now

None of this is built. First: publish, and see whether people keep using it after the first week
(the streak and level numbers are the signal). Paid packs only make sense once there's retention.

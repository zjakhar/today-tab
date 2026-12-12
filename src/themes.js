// How projects are presented in each skin: words, whether bosses are drawn, and HP vs progress.
// Plain mode shows ordinary projects; Hero shows bosses; Pet shows adventures; Monster, battles.
// The rules underneath (damage, rewards) are the same everywhere. Words are in data/themes.json.

import THEMES from "./data/themes.json" with { type: "json" };
import { displayName } from "./monsters.js";

/** Fill "{name}"-style placeholders. Unknown ones are left as they are. */
export function fill(template, vars) {
  return template.replace(/\{(\w+)\}/g, (m, key) => (key in vars ? String(vars[key]) : m));
}

/** The theme for a state's skin, with the companion's name filled in where the words use it. */
export function themeFor(state) {
  const raw = THEMES[state.skin] ?? THEMES.plain;
  const vars = { pet: state.pet?.name ?? "Your pet" };
  const active = state.monsters?.team.find((c) => c.id === state.monsters.active);
  if (active) vars.creature = displayName(active);
  const t = {};
  for (const [k, v] of Object.entries(raw)) t[k] = typeof v === "string" ? fill(v, vars) : v;
  return t;
}

export { THEMES };

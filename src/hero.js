// Hero mode: classes, looks, stats and titles. Pure: no DOM, no chrome.*, no task storage.
// It turns the XP engine's numbers (level, XP per category, streak, tasks done) into a character.
// All content is data: src/data/hero.json.

import HERO from "./data/hero.json" with { type: "json" };
import { SLOTS, lootInfo } from "./bosses.js";

export const STATS = HERO.stats;
export const CLASSES = HERO.classes;
export const LOOK = HERO.look;
export const TITLES = HERO.titles;
export const NAME_MAX = 24;

const CLASS_IDS = new Set(CLASSES.map((c) => c.id));
const TITLE_IDS = new Set(TITLES.map((t) => t.id));

export const classInfo = (id) => CLASSES.find((c) => c.id === id);
export const titleInfo = (id) => TITLES.find((t) => t.id === id);

/** Stat points from a category's XP: 1 + √(xp ÷ 10), rounded down. Quick at first, slower later. */
export function statFromXp(xp) {
  return 1 + Math.floor(Math.sqrt(Math.max(0, xp) / HERO.statCurve.divisor));
}

/** XP a stat needs, in its category, to reach `points` (before any class bonus). */
export function xpForStat(points) {
  return (points - 1) ** 2 * HERO.statCurve.divisor;
}

/** All five stats. The class's own stat gets a starting bonus. */
export function statsFor(categoryXp, classId) {
  const bonusStat = classInfo(classId)?.stat;
  return Object.fromEntries(
    STATS.map((s) => [s.id, statFromXp(categoryXp[s.category] ?? 0) + (s.id === bonusStat ? HERO.classStatBonus : 0)])
  );
}

/** Is a title's condition met? `p` = { level, streak, tasksDone, stats }. */
export function meetsTitle(title, p) {
  const w = title.when;
  if (w.tasks !== undefined) return p.tasksDone >= w.tasks;
  if (w.level !== undefined) return p.level >= w.level;
  if (w.streak !== undefined) return p.streak >= w.streak;
  if (w.stat !== undefined) return (p.stats[w.stat] ?? 0) >= w.min;
  if (w.bosses !== undefined) return (p.bosses ?? 0) >= w.bosses;
  return false;
}

/** Ids of titles whose conditions are met now and that the hero doesn't have yet, in list order. */
export function newTitles(hero, progress) {
  const have = new Set(hero.titles);
  return TITLES.filter((t) => !have.has(t.id) && meetsTitle(t, progress)).map((t) => t.id);
}

/** A hero from the creation form. Returns null if anything is invalid. */
export function createHero({ name, classId, look }) {
  const hero = { name: String(name ?? "").trim(), classId, look: { ...look }, titles: [], activeTitle: null, equipped: {} };
  return isValidHero(hero) ? hero : null;
}

export function isValidHero(hero) {
  if (hero === null || typeof hero !== "object") return false;
  if (typeof hero.name !== "string" || !hero.name.trim() || hero.name.length > NAME_MAX) return false;
  if (!CLASS_IDS.has(hero.classId)) return false;
  const look = hero.look;
  if (look === null || typeof look !== "object") return false;
  for (const part of Object.keys(LOOK)) if (!LOOK[part].includes(look[part])) return false;
  if (!Array.isArray(hero.titles) || !hero.titles.every((id) => TITLE_IDS.has(id))) return false;
  if (new Set(hero.titles).size !== hero.titles.length) return false;
  if (hero.activeTitle !== null && !hero.titles.includes(hero.activeTitle)) return false;
  // Loot worn, by slot: { head: "gilded-crown" }. (Whether it's owned is checked against game.loot.)
  const eq = hero.equipped;
  if (eq === null || typeof eq !== "object" || Array.isArray(eq)) return false;
  return Object.entries(eq).every(([slot, id]) => SLOTS.includes(slot) && lootInfo(id)?.slot === slot);
}

/**
 * The system messages to show for a change, from snapshots taken before and after it.
 * A snapshot is { xp, level, stats, titles }. Losses (unchecking) are silent.
 */
export function progressEvents(before, after) {
  const events = [];
  const gained = after.xp - before.xp;
  if (gained > 0) events.push({ type: "xp", text: `+${gained} XP` });
  if (after.level > before.level) events.push({ type: "level", text: `Level Up! You are now Level ${after.level}` });
  for (const s of STATS) {
    const up = after.stats[s.id] - before.stats[s.id];
    if (up > 0) events.push({ type: "stat", text: `${s.id} +${up}` });
  }
  for (const id of after.titles) {
    if (!before.titles.includes(id)) events.push({ type: "title", text: `Title unlocked: ${titleInfo(id).name}` });
  }
  return events;
}

// v3: projects as bosses. Pure: no DOM, no chrome.*. A project is a boss whose HP is the total
// damage of its steps; each finished step deals damage by its priority (the same numbers as task
// XP). When every step is done the boss is defeated: a one-off XP reward, a trophy, and loot.
// Content (boss types, encounters, loot, limits) is data: src/data/bosses.json.

import DATA from "./data/bosses.json" with { type: "json" };
import TASK_OPTIONS from "./data/task-options.json" with { type: "json" };

export const LIMITS = DATA.limits;
export const BOSS_TYPES = DATA.bossTypes;
export const ENCOUNTERS = DATA.encounters;
export const LOOT = DATA.loot;
export const RAGE_DAYS = DATA.rageDays;
export const SLOTS = ["head", "face", "neck"];

const DAMAGE = Object.fromEntries(TASK_OPTIONS.priorities.map((p) => [p.id, p.xp]));
const BOSS_IDS = new Set(BOSS_TYPES.map((b) => b.id));
const LOOT_IDS = new Set(LOOT.map((l) => l.id));

export const bossType = (id) => BOSS_TYPES.find((b) => b.id === id) ?? BOSS_TYPES[0];
export const lootInfo = (id) => LOOT.find((l) => l.id === id);
export const isBossType = (id) => BOSS_IDS.has(id);
export const isLoot = (id) => LOOT_IDS.has(id);

/** A small stable hash, so "random" picks (boss type, encounter, loot) never change on reload. */
export function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export const stepDamage = (step) => DAMAGE[step.priority] ?? 0;

/** { max, current } HP: max is every step's damage; each finished step takes its damage off. */
export function bossHp(project) {
  let max = 0;
  let dealt = 0;
  for (const step of project.steps) {
    max += stepDamage(step);
    if (step.done) dealt += stepDamage(step);
  }
  return { max, current: max - dealt };
}

/** Defeated when it has steps and all of them are done. */
export const isDefeated = (project) => project.steps.length > 0 && project.steps.every((s) => s.done);

/** Days between two "YYYY-MM-DD" keys. */
export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** A boss left alone for RAGE_DAYS or more grows restless: a nudge, never a penalty. */
export function isRaging(project, today) {
  return daysBetween(project.touchedOn, today) >= RAGE_DAYS;
}

export const bossTypeFor = (projectId) => BOSS_TYPES[hash(projectId) % BOSS_TYPES.length].id;
export const encounterFor = (taskId) => ENCOUNTERS[hash(taskId) % ENCOUNTERS.length];

/** XP for defeating a boss. */
export const rewardXp = (maxHp) => DATA.reward.baseXp + DATA.reward.xpPerHp * maxHp;

/** The loot a boss drops: one item the player doesn't own yet, picked by project id. Null if none left. */
export function lootFor(projectId, owned) {
  const left = LOOT.filter((l) => !owned.includes(l.id));
  return left.length ? left[hash(`loot:${projectId}`) % left.length].id : null;
}

// The XP engine, shared by every skin (Hero now; Pet and Monster later). Pure: no DOM, no chrome.*,
// no knowledge of how tasks are stored. Numbers come from src/data/xp-rules.json and the "xp" of
// each priority in src/data/task-options.json.
//
// Today's XP is *derived* from today's tasks, never stored: finished tasks count, unfinished ones
// don't. So unchecking a task takes its XP back, and toggling can't farm XP. At the end of a day,
// that day's XP is banked into the game's running totals (see bankDay).

import RULES from "./data/xp-rules.json" with { type: "json" };
import FOCUS from "./data/focus.json" with { type: "json" };
import TASK_OPTIONS from "./data/task-options.json" with { type: "json" };

const XP_BY_PRIORITY = Object.fromEntries(TASK_OPTIONS.priorities.map((p) => [p.id, p.xp]));
export const TOP_THREE_BONUS = RULES.topThreeBonus;
export const STREAK_MILESTONES = RULES.streakMilestones;

export function createGame() {
  return { xp: 0, byCategory: {}, tasksDone: 0, bossesDefeated: 0, loot: [], bankedDate: null };
}

/** XP for finishing one task, from its priority. */
export function taskXp(task) {
  return XP_BY_PRIORITY[task.priority] ?? 0;
}

/**
 * Everything earned on one day.
 *   tasks       the day's tasks (only finished ones count)
 *   dayComplete whether the Top 3 are all done
 *   streakDays  the streak length counting this day
 * Bonuses need the Top 3 done; a streak bonus is paid on the day the streak reaches a milestone.
 */
export function dayXp({ tasks, dayComplete, streakDays, focusSessions = 0 }) {
  let fromTasks = 0;
  let count = 0;
  const byCategory = {};
  for (const task of tasks) {
    if (!task.done) continue;
    count++;
    const xp = taskXp(task);
    fromTasks += xp;
    if (task.category) byCategory[task.category] = (byCategory[task.category] ?? 0) + xp;
  }
  const topThree = dayComplete ? TOP_THREE_BONUS : 0;
  const streak = dayComplete ? (STREAK_MILESTONES.find((m) => m.days === streakDays)?.xp ?? 0) : 0;
  const focus = Math.min(focusSessions, FOCUS.maxSessionsPerDay) * FOCUS.bonusXp;
  return { tasks: fromTasks, topThree, streak, focus, total: fromTasks + topThree + streak + focus, byCategory, count };
}

/** Add a finished day's XP to the game. Each date is banked at most once. */
export function bankDay(game, date, earned) {
  if (game.bankedDate && date <= game.bankedDate) return game;
  const byCategory = { ...game.byCategory };
  for (const [category, xp] of Object.entries(earned.byCategory)) {
    byCategory[category] = (byCategory[category] ?? 0) + xp;
  }
  return { ...game, xp: game.xp + earned.total, byCategory, tasksDone: game.tasksDone + earned.count, bankedDate: date };
}

/** XP needed to go from `level` to the next one: 100, 283, 520, 800, … (steeper each level). */
export function xpToNext(level) {
  return Math.round(RULES.levelCurve.base * level ** RULES.levelCurve.exponent);
}

/** Level and progress for a total amount of XP. Everyone starts at level 1. */
export function levelInfo(totalXp) {
  let level = 1;
  let rest = Math.max(0, totalXp);
  while (rest >= xpToNext(level)) {
    rest -= xpToNext(level);
    level++;
  }
  const needed = xpToNext(level);
  return { level, xpIntoLevel: rest, xpForNext: needed, progress: rest / needed };
}

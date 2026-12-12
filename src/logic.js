// Pure state logic for Today Tab. No DOM or chrome.* APIs here, so it can be unit-tested in Node.
// Every function returns a new state object instead of mutating the one it was given.

import TASK_OPTIONS from "./data/task-options.json" with { type: "json" };
import * as xp from "./xp.js";
import * as hero from "./hero.js";

// v2: every task has a priority (1–4, 4 = none) and a category (an id from task-options.json, or null).
// v3: a "game" object holds banked XP (see xp.js). Today's XP isn't stored; it comes from today's tasks.
// v4: game.tasksDone counts finished tasks; "hero" is null until a hero is created (Hero mode).
export const STATE_VERSION = 4;
export const FOCUS_COUNT = 3; // the first 3 tasks are today's Top 3; only they count for the streak
export const MAX_TASKS = 10;
const MAX_HISTORY_DAYS = 400;

// Priorities and categories are data, not code: see src/data/task-options.json.
export const PRIORITIES = TASK_OPTIONS.priorities;
export const CATEGORIES = TASK_OPTIONS.categories;
export const DEFAULT_PRIORITY = 4;
const PRIORITY_IDS = new Set(PRIORITIES.map((p) => p.id));
const CATEGORY_IDS = new Set(CATEGORIES.map((c) => c.id));

export const isPriority = (value) => PRIORITY_IDS.has(value);
export const isCategory = (value) => value === null || CATEGORY_IDS.has(value);
export const priorityInfo = (id) => PRIORITIES.find((p) => p.id === id);
export const categoryInfo = (id) => CATEGORIES.find((c) => c.id === id);

/** Find a category by id or alias, ignoring case: "gym" → "fitness". */
export function findCategory(word) {
  const w = word.toLowerCase();
  return CATEGORIES.find((c) => c.id === w || c.aliases.includes(w))?.id;
}

/**
 * Pull shortcuts out of typed text: "p1"–"p4" sets the priority and "#fitness" (or an alias such as
 * "#gym") sets the category. Unknown #tags stay in the text. The last shortcut of each kind wins.
 *   "Gym session #workout p1" → { text: "Gym session", priority: 1, category: "fitness" }
 */
export function parseTaskInput(input) {
  const result = { text: "" };
  const words = [];
  for (const word of input.trim().split(/\s+/)) {
    const p = /^p([1-4])$/i.exec(word);
    const tag = /^#([\w-]+)$/.exec(word);
    const category = tag && findCategory(tag[1]);
    if (p) result.priority = Number(p[1]);
    else if (category) result.category = category;
    else if (word) words.push(word);
  }
  result.text = words.join(" ");
  return result;
}

/** Local calendar date as "YYYY-MM-DD". */
export function dateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Shift a "YYYY-MM-DD" key by n days. */
export function addDays(key, n) {
  const [y, m, d] = key.split("-").map(Number);
  return dateKey(new Date(y, m - 1, d + n));
}

export function createState(today = dateKey()) {
  return {
    version: STATE_VERSION,
    day: { date: today, tasks: [] },
    completedDays: [],
    game: xp.createGame(),
    hero: null,
  };
}

// Each entry upgrades a state from version N to N + 1. Add one whenever the shape changes.
const MIGRATIONS = {
  // v1 → v2: tasks gain a priority and a category.
  1: (state) => ({
    ...state,
    version: 2,
    day: {
      ...state.day,
      tasks: (state.day?.tasks ?? []).map((t) => ({ ...t, priority: DEFAULT_PRIORITY, category: null })),
    },
  }),
  // v2 → v3: XP starts at zero. Past days aren't credited: their tasks weren't kept.
  2: (state) => ({ ...state, version: 3, game: { xp: 0, byCategory: {}, bankedDate: null } }),
  // v3 → v4: count finished tasks from here on, and no hero yet.
  3: (state) => ({ ...state, version: 4, game: { ...state.game, tasksDone: 0 }, hero: null }),
};

/**
 * True when the stored data was written by a newer version of the extension (e.g. updated on
 * another computer and synced here). That data must never be overwritten by this older code.
 */
export function isNewerVersion(raw) {
  return Boolean(raw) && typeof raw.version === "number" && raw.version > STATE_VERSION;
}

/** Bring a stored state up to the current version. Unknown or missing data starts fresh. */
export function migrate(raw, today = dateKey()) {
  if (!raw || typeof raw !== "object" || typeof raw.version !== "number") {
    return createState(today);
  }
  let state = raw;
  while (state.version < STATE_VERSION) {
    const step = MIGRATIONS[state.version];
    if (!step) return createState(today);
    state = step(state);
  }
  if (!isValidState(state)) return createState(today);
  return state;
}

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

function isValidTask(task) {
  return (
    task !== null &&
    typeof task === "object" &&
    typeof task.id === "string" &&
    task.id.length > 0 &&
    typeof task.text === "string" &&
    task.text.trim().length > 0 &&
    typeof task.done === "boolean" &&
    isPriority(task.priority) &&
    isCategory(task.category) &&
    (task.eventId === undefined || (typeof task.eventId === "string" && task.eventId.length > 0))
  );
}

/** True if state has exactly the current shape. Anything else is treated as corrupt. */
export function isValidState(state) {
  if (state === null || typeof state !== "object" || state.version !== STATE_VERSION) return false;

  const { day, completedDays } = state;
  if (day === null || typeof day !== "object") return false;
  if (typeof day.date !== "string" || !DATE_KEY.test(day.date)) return false;
  if (!Array.isArray(day.tasks) || day.tasks.length > MAX_TASKS) return false;
  if (!day.tasks.every(isValidTask)) return false;
  if (new Set(day.tasks.map((t) => t.id)).size !== day.tasks.length) return false;

  return (
    Array.isArray(completedDays) &&
    completedDays.every((d) => typeof d === "string" && DATE_KEY.test(d)) &&
    isValidGame(state.game) &&
    (state.hero === null || hero.isValidHero(state.hero))
  );
}

const isXpAmount = (n) => Number.isSafeInteger(n) && n >= 0;

function isValidGame(game) {
  if (game === null || typeof game !== "object") return false;
  if (!isXpAmount(game.xp) || !isXpAmount(game.tasksDone)) return false;
  if (game.bankedDate !== null && !(typeof game.bankedDate === "string" && DATE_KEY.test(game.bankedDate))) return false;
  const { byCategory } = game;
  if (byCategory === null || typeof byCategory !== "object" || Array.isArray(byCategory)) return false;
  return Object.entries(byCategory).every(([id, n]) => CATEGORY_IDS.has(id) && isXpAmount(n));
}

/**
 * If the stored day isn't today, start a new day that carries over the last day's unfinished
 * tasks, in order (so unfinished Top 3 tasks stay on top). Finished tasks are dropped. A carried
 * task loses its eventId: that event belonged to the old day. History and streak are kept; the old
 * day was already counted (or not) as its tasks were checked off.
 */
export function startDay(state, today = dateKey()) {
  if (state.day.date === today) return state;
  // Bank the finished day's XP before its done tasks are cleared.
  const game = xp.bankDay(state.game, state.day.date, earnedOn(state, state.day));
  const carried = state.day.tasks
    .filter((t) => !t.done)
    .map(({ eventId, ...task }) => task)
    .slice(0, MAX_TASKS);
  return { ...state, game, day: { date: today, tasks: carried } };
}

// ---- XP (the rules are in xp.js; these connect them to the task state) ----

function earnedOn(state, day) {
  const dayComplete = isDayComplete(day);
  return xp.dayXp({ tasks: day.tasks, dayComplete, streakDays: dayComplete ? streak(state, day.date) : 0 });
}

/** XP earned so far today. Changes as tasks are checked and unchecked. */
export function todayXp(state) {
  return earnedOn(state, state.day);
}

/** Banked XP plus today's: the number levels are worked out from. */
export function totalXp(state) {
  return state.game.xp + todayXp(state).total;
}

/** XP per category (banked plus today), for stats in Hero mode and the other skins. */
export function categoryXp(state) {
  const totals = { ...state.game.byCategory };
  for (const [id, n] of Object.entries(todayXp(state).byCategory)) totals[id] = (totals[id] ?? 0) + n;
  return totals;
}

/** The Top 3: the first FOCUS_COUNT tasks. Anything after them is "also today". */
export function focusTasks(day) {
  return day.tasks.slice(0, FOCUS_COUNT);
}

/** A day counts for the streak when there are at least 3 tasks and the Top 3 are all done. */
export function isDayComplete(day) {
  return day.tasks.length >= FOCUS_COUNT && focusTasks(day).every((t) => t.done);
}

/** Record or un-record today in completedDays to match the current tasks. */
function syncCompletion(state) {
  const date = state.day.date;
  const others = state.completedDays.filter((d) => d !== date);
  const completedDays = isDayComplete(state.day) ? [...others, date].sort() : others;
  return { ...state, completedDays: completedDays.slice(-MAX_HISTORY_DAYS) };
}

function withTasks(state, tasks) {
  return syncCompletion({ ...state, day: { ...state.day, tasks } });
}

function newId() {
  return Math.random().toString(36).slice(2, 10);
}

/**
 * Append a task. Typed text is parsed for shortcuts ("Run p1 #fitness"). Pass { eventId } when it
 * comes from a calendar event: its title is taken as-is, and the same event can't be added twice
 * while its task is on the list.
 */
export function addTask(state, text, id = newId(), { eventId } = {}) {
  const parsed = eventId === undefined ? parseTaskInput(text) : { text: text.trim() };
  if (!parsed.text || state.day.tasks.length >= MAX_TASKS) return state;
  if (eventId !== undefined && hasEventTask(state, eventId)) return state;
  const task = {
    id,
    text: parsed.text,
    done: false,
    priority: parsed.priority ?? DEFAULT_PRIORITY,
    category: parsed.category ?? null,
  };
  if (eventId !== undefined) task.eventId = eventId;
  return withTasks(state, [...state.day.tasks, task]);
}

function updateTask(state, id, changes) {
  const task = state.day.tasks.find((t) => t.id === id);
  if (!task || Object.entries(changes).every(([k, v]) => task[k] === v)) return state;
  return withTasks(
    state,
    state.day.tasks.map((t) => (t.id === id ? { ...t, ...changes } : t))
  );
}

export function setPriority(state, id, priority) {
  return isPriority(priority) ? updateTask(state, id, { priority }) : state;
}

export function setCategory(state, id, category) {
  return isCategory(category) ? updateTask(state, id, { category }) : state;
}

export function hasEventTask(state, eventId) {
  return state.day.tasks.some((t) => t.eventId === eventId);
}

/**
 * Move a task so it ends up at position `toIndex` (0-based, clamped to the list). Used by drag and
 * drop; dropping into positions 0–2 is how a task joins the Top 3.
 */
export function moveTaskTo(state, id, toIndex) {
  const tasks = [...state.day.tasks];
  const from = tasks.findIndex((t) => t.id === id);
  if (from === -1) return state;
  const [task] = tasks.splice(from, 1);
  const to = Math.max(0, Math.min(toIndex, tasks.length));
  if (to === from) return state;
  tasks.splice(to, 0, task);
  return withTasks(state, tasks);
}

/** Move a task one step up (delta -1) or down (+1): the Alt+↑ / Alt+↓ shortcut. */
export function moveTask(state, id, delta) {
  const from = state.day.tasks.findIndex((t) => t.id === id);
  const to = from + delta;
  if (from === -1 || to < 0 || to >= state.day.tasks.length) return state;
  return moveTaskTo(state, id, to);
}

/**
 * Change a task's text; shortcuts typed into it ("p2", "#learning") set its priority or category.
 * Empty text removes the task, but text that was only shortcuts keeps the old text.
 */
export function editTask(state, id, text) {
  const task = state.day.tasks.find((t) => t.id === id);
  if (!task) return state;
  const parsed = parseTaskInput(text);
  const hasShortcut = parsed.priority !== undefined || parsed.category !== undefined;
  if (!parsed.text && !hasShortcut) return removeTask(state, id);

  const changes = { text: parsed.text || task.text };
  if (parsed.priority !== undefined) changes.priority = parsed.priority;
  if (parsed.category !== undefined) changes.category = parsed.category;
  return updateTask(state, id, changes); // no change: same object, so nothing re-renders
}

export function toggleTask(state, id) {
  return withTasks(
    state,
    state.day.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
  );
}

export function removeTask(state, id) {
  return withTasks(state, state.day.tasks.filter((t) => t.id !== id));
}

/**
 * Consecutive days with all 3 tasks done. Today counts once it's complete;
 * until then the streak from yesterday is still alive.
 */
export function streak(state, today = dateKey()) {
  const done = new Set(state.completedDays);
  let cursor = done.has(today) ? today : addDays(today, -1);
  let count = 0;
  while (done.has(cursor)) {
    count++;
    cursor = addDays(cursor, -1);
  }
  return count;
}

// ---- Hero mode (the rules are in hero.js) ----

/** Tasks finished ever: banked plus today's. */
export function tasksDone(state) {
  return state.game.tasksDone + todayXp(state).count;
}

/** Everything Hero mode shows, worked out from the state. */
export function heroProgress(state, today = state.day.date) {
  const total = totalXp(state);
  return {
    xp: total,
    level: xp.levelInfo(total).level,
    streak: streak(state, today),
    tasksDone: tasksDone(state),
    stats: hero.statsFor(categoryXp(state), state.hero?.classId),
    titles: state.hero?.titles ?? [],
  };
}

/** Add any titles the hero has just earned. Titles are never taken away. */
export function unlockTitles(state) {
  if (!state.hero) return state;
  const earned = hero.newTitles(state.hero, heroProgress(state));
  if (!earned.length) return state;
  return { ...state, hero: { ...state.hero, titles: [...state.hero.titles, ...earned] } };
}

/** Create or edit the hero (name, class, look). Earned titles are kept. Invalid input: unchanged. */
export function saveHero(state, fields) {
  const made = hero.createHero(fields);
  if (!made) return state;
  const titles = state.hero?.titles ?? [];
  const activeTitle = state.hero?.activeTitle ?? null;
  return unlockTitles({ ...state, hero: { ...made, titles, activeTitle } });
}

/** Show a title under the hero's name (null for none). Only earned titles can be shown. */
export function setActiveTitle(state, id) {
  if (!state.hero || (id !== null && !state.hero.titles.includes(id))) return state;
  if (state.hero.activeTitle === id) return state;
  return { ...state, hero: { ...state.hero, activeTitle: id } };
}

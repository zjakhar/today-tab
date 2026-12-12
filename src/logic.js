// Pure state logic for Daily Safar. No DOM or chrome.* APIs here, so it can be unit-tested in Node.
// Every function returns a new state object instead of mutating the one it was given.

import TASK_OPTIONS from "./data/task-options.json" with { type: "json" };
import * as xp from "./xp.js";
import * as hero from "./hero.js";
import * as bosses from "./bosses.js";
import * as pet from "./pet.js";
import * as monsters from "./monsters.js";
import { themeFor, fill } from "./themes.js";

// v2: every task has a priority (1–4, 4 = none) and a category (an id from task-options.json, or null).
// v3: a "game" object holds banked XP (see xp.js). Today's XP isn't stored; it comes from today's tasks.
// v4: game.tasksDone counts finished tasks; "hero" is null until a hero is created (Hero mode).
// v5: "projects" (bosses, each with steps) and "trophies" (defeated bosses); game.bossesDefeated,
// game.loot (items won from bosses); hero.equipped (loot worn, by slot). Tasks may carry a stepRef.
// v6: "skin" picks how progress is shown (plain, hero, pet, monster); "pet" and "monsters" hold
// those companions. Switching skins never loses anything: each keeps its own data.
export const STATE_VERSION = 8;
export const SKINS = ["plain", "hero", "pet", "monster"];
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
export function parseTaskInput(input, { priority: allowPriority = true } = {}) {
  const result = { text: "" };
  const words = [];
  for (const word of input.trim().split(/\s+/)) {
    const p = allowPriority && /^p([1-4])$/i.exec(word);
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
    projects: [],
    trophies: [],
    skin: "plain",
    pet: null,
    monsters: null,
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
  // v4 → v5: projects and trophies start empty; no loot yet.
  4: (state) => ({
    ...state,
    version: 5,
    game: { ...state.game, bossesDefeated: 0, loot: [] },
    hero: state.hero ? { ...state.hero, equipped: {} } : null,
    projects: [],
    trophies: [],
  }),
  // v5 → v6: whoever had a hero keeps Hero mode; everyone else starts plain.
  5: (state) => ({ ...state, version: 6, skin: state.hero ? "hero" : "plain", pet: null, monsters: null }),
  // v6 → v7: finished focus sessions (ids) are kept on the day. Nothing to fill in: none yet.
  6: (state) => ({ ...state, version: 7 }),
  // v7 → v8: tasks, steps and projects can be linked to Todoist (todoistId). Nothing linked yet.
  7: (state) => ({ ...state, version: 8 }),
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
    (task.eventId === undefined || (typeof task.eventId === "string" && task.eventId.length > 0)) &&
    (task.stepRef === undefined || (typeof task.stepRef === "string" && task.stepRef.includes(":"))) &&
    isOptionalTodoistId(task.todoistId)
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
  if (day.focusSessions !== undefined && !isValidFocusSessions(day.focusSessions)) return false;
  if (day.todoistSkip !== undefined && !(Array.isArray(day.todoistSkip) && day.todoistSkip.length <= MAX_TODOIST_SKIP && day.todoistSkip.every(isTodoistId))) return false;

  return (
    Array.isArray(completedDays) &&
    completedDays.every((d) => typeof d === "string" && DATE_KEY.test(d)) &&
    isValidGame(state.game) &&
    (state.hero === null || (hero.isValidHero(state.hero) && ownsEquipped(state))) &&
    Array.isArray(state.projects) &&
    state.projects.length <= bosses.LIMITS.projects &&
    state.projects.every(isValidProject) &&
    new Set(state.projects.map((p) => p.id)).size === state.projects.length &&
    Array.isArray(state.trophies) &&
    state.trophies.length <= bosses.LIMITS.trophies &&
    state.trophies.every(isValidTrophy) &&
    SKINS.includes(state.skin) &&
    (state.pet === null || pet.isValidPet(state.pet)) &&
    (state.monsters === null || monsters.isValidMonsters(state.monsters))
  );
}

const isXpAmount = (n) => Number.isSafeInteger(n) && n >= 0;

function isValidGame(game) {
  if (game === null || typeof game !== "object") return false;
  if (!isXpAmount(game.xp) || !isXpAmount(game.tasksDone) || !isXpAmount(game.bossesDefeated)) return false;
  if (!Array.isArray(game.loot) || !game.loot.every(bosses.isLoot) || new Set(game.loot).size !== game.loot.length) return false;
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
  return xp.dayXp({
    tasks: day.tasks, dayComplete, streakDays: dayComplete ? streak(state, day.date) : 0,
    focusSessions: day.focusSessions?.length ?? 0,
  });
}

/** XP earned so far today. Changes as tasks are checked and unchecked. */
// ---- Focus sessions (timer rules are in focus.js; the bonus is in xp.js) ----

const SESSION_ID = /^[a-z0-9]{1,12}$/;
const MAX_FOCUS_IDS = 12;

function isValidFocusSessions(ids) {
  return Array.isArray(ids) && ids.length <= MAX_FOCUS_IDS && ids.every((id) => typeof id === "string" && SESSION_ID.test(id)) &&
    new Set(ids).size === ids.length;
}

/**
 * Credit finished focus sessions from this computer's `focusDone` list. Only sessions that ended
 * today count, each once (by id), and only up to a daily cap. Returns the state unchanged when
 * there is nothing new, so pages can call it freely.
 */
export function creditFocus(state, done) {
  const have = state.day.focusSessions ?? [];
  const fresh = (Array.isArray(done) ? done : [])
    .filter((e) => e && e.date === state.day.date && typeof e.id === "string" && SESSION_ID.test(e.id) && !have.includes(e.id))
    .map((e) => e.id);
  const ids = [...new Set([...have, ...fresh])].slice(0, MAX_FOCUS_IDS);
  if (ids.length === have.length) return state;
  return { ...state, day: { ...state.day, focusSessions: ids } };
}

/** How many focus sessions have been credited today. */
export function focusCount(state) {
  return state.day.focusSessions?.length ?? 0;
}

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
  const task = state.day.tasks.find((t) => t.id === id);
  if (!task) return state;
  const next = withTasks(
    state,
    state.day.tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
  );
  if (!task.stepRef) return next;
  const [projectId, stepId] = task.stepRef.split(":");
  return setStepDone(next, projectId, stepId, !task.done);
}

export function removeTask(state, id) {
  const task = state.day.tasks.find((t) => t.id === id);
  const next = withTasks(state, state.day.tasks.filter((t) => t.id !== id));
  // A Todoist task deleted here stays off today's list: the next sync must not bring it back.
  return task?.todoistId ? skipTodoist(next, task.todoistId) : next;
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
    bosses: state.game.bossesDefeated,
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
  const equipped = state.hero?.equipped ?? {};
  // Creating a hero switches to Hero mode; editing one later doesn't change the skin.
  const skin = state.hero ? state.skin : "hero";
  return unlockTitles({ ...state, skin, hero: { ...made, titles, activeTitle, equipped } });
}

/** Show a title under the hero's name (null for none). Only earned titles can be shown. */
export function setActiveTitle(state, id) {
  if (!state.hero || (id !== null && !state.hero.titles.includes(id))) return state;
  if (state.hero.activeTitle === id) return state;
  return { ...state, hero: { ...state.hero, activeTitle: id } };
}

// ---- v3: projects as bosses (the rules are in bosses.js) ----

export const PROJECT_ID = /^[a-z0-9]{1,16}$/;
const isText = (v, max) => typeof v === "string" && v.trim().length > 0 && v.length <= max;

function isValidStep(step) {
  return (
    step !== null && typeof step === "object" &&
    typeof step.id === "string" && step.id.length > 0 &&
    isText(step.text, bosses.LIMITS.stepLength) &&
    typeof step.done === "boolean" &&
    isPriority(step.priority) &&
    isOptionalTodoistId(step.todoistId)
  );
}

function isValidProject(p) {
  return (
    p !== null && typeof p === "object" &&
    typeof p.id === "string" && PROJECT_ID.test(p.id) &&
    isText(p.name, bosses.LIMITS.nameLength) &&
    bosses.isBossType(p.bossType) &&
    isCategory(p.category) &&
    typeof p.createdOn === "string" && DATE_KEY.test(p.createdOn) &&
    typeof p.touchedOn === "string" && DATE_KEY.test(p.touchedOn) &&
    Array.isArray(p.steps) && p.steps.length <= bosses.LIMITS.steps &&
    p.steps.every(isValidStep) &&
    isOptionalTodoistId(p.todoistId) &&
    new Set(p.steps.map((st) => st.id)).size === p.steps.length
  );
}

function isValidTrophy(t) {
  return (
    t !== null && typeof t === "object" &&
    isText(t.name, bosses.LIMITS.nameLength) &&
    bosses.isBossType(t.bossType) &&
    typeof t.defeatedOn === "string" && DATE_KEY.test(t.defeatedOn) &&
    isXpAmount(t.hp)
  );
}

function ownsEquipped(state) {
  return Object.values(state.hero.equipped).every((id) => state.game.loot.includes(id));
}

const stepRef = (projectId, stepId) => `${projectId}:${stepId}`;
const findProject = (state, id) => state.projects.find((p) => p.id === id);
const withProjects = (state, projects) => ({ ...state, projects });

function updateProject(state, id, fn) {
  const project = findProject(state, id);
  if (!project) return state;
  const next = fn(project);
  if (next === project) return state;
  return withProjects(state, state.projects.map((p) => (p.id === id ? next : p)));
}

/** A new boss. "#category" in the name sets the project's category, as in tasks. (Projects have no
 * priority, so "p1" stays part of the name.) */
export function addProject(state, name, id = newId()) {
  const parsed = parseTaskInput(name, { priority: false });
  const text = parsed.text.slice(0, bosses.LIMITS.nameLength);
  if (!text || state.projects.length >= bosses.LIMITS.projects || !PROJECT_ID.test(id) || findProject(state, id)) return state;
  const today = state.day.date;
  const project = {
    id, name: text, bossType: bosses.bossTypeFor(id), category: parsed.category ?? null,
    createdOn: today, touchedOn: today, steps: [],
  };
  return withProjects(state, [...state.projects, project]);
}

export function renameProject(state, id, name) {
  const text = name.trim().slice(0, bosses.LIMITS.nameLength);
  if (!text) return state;
  return updateProject(state, id, (p) => (p.name === text ? p : { ...p, name: text }));
}

export function setProjectCategory(state, id, category) {
  if (!isCategory(category)) return state;
  return updateProject(state, id, (p) => (p.category === category ? p : { ...p, category }));
}

/** Drop a stepRef from today's tasks (the task stays, as a plain task). */
function unlinkTasks(state, matches) {
  if (!state.day.tasks.some((t) => t.stepRef && matches(t.stepRef))) return state;
  return withTasks(state, state.day.tasks.map((t) => {
    if (!t.stepRef || !matches(t.stepRef)) return t;
    const { stepRef: _, ...rest } = t;
    return rest;
  }));
}

/** Give up on a project. Its steps already on today's list stay there as plain tasks. */
export function removeProject(state, id) {
  if (!findProject(state, id)) return state;
  return unlinkTasks(withProjects(state, state.projects.filter((p) => p.id !== id)), (ref) => ref.startsWith(`${id}:`));
}

/** Add a step ("fight"). p1–p3 in the text set how hard it is (its damage). */
export function addStep(state, projectId, text, id = newId()) {
  const parsed = parseTaskInput(text);
  const stepText = parsed.text.slice(0, bosses.LIMITS.stepLength);
  if (!stepText) return state;
  return updateProject(state, projectId, (p) => {
    if (p.steps.length >= bosses.LIMITS.steps || p.steps.some((st) => st.id === id)) return p;
    const step = { id, text: stepText, done: false, priority: parsed.priority ?? DEFAULT_PRIORITY };
    return { ...p, steps: [...p.steps, step], touchedOn: state.day.date };
  });
}

export function removeStep(state, projectId, stepId) {
  const next = updateProject(state, projectId, (p) =>
    p.steps.some((st) => st.id === stepId) ? { ...p, steps: p.steps.filter((st) => st.id !== stepId) } : p
  );
  return resolveDefeats(unlinkTasks(next, (ref) => ref === stepRef(projectId, stepId)));
}

export function setStepPriority(state, projectId, stepId, priority) {
  if (!isPriority(priority)) return state;
  return updateProject(state, projectId, (p) => {
    const step = p.steps.find((st) => st.id === stepId);
    if (!step || step.done || step.priority === priority) return p;
    return { ...p, steps: p.steps.map((st) => (st.id === stepId ? { ...st, priority } : st)) };
  });
}

/** Check a step off (or back on) from the project page. A linked task on today's list follows. */
export function setStepDone(state, projectId, stepId, done) {
  const ref = stepRef(projectId, stepId);
  let next = updateProject(state, projectId, (p) => {
    const step = p.steps.find((st) => st.id === stepId);
    if (!step || step.done === done) return p;
    return { ...p, touchedOn: state.day.date, steps: p.steps.map((st) => (st.id === stepId ? { ...st, done } : st)) };
  });
  if (next === state) return state;
  if (next.day.tasks.some((t) => t.stepRef === ref && t.done !== done)) {
    next = withTasks(next, next.day.tasks.map((t) => (t.stepRef === ref ? { ...t, done } : t)));
  }
  return resolveDefeats(next);
}

export const hasStepTask = (state, projectId, stepId) =>
  state.day.tasks.some((t) => t.stepRef === stepRef(projectId, stepId));

/** Put a step on today's list as a task, so it earns task XP too. */
export function addStepToToday(state, projectId, stepId, id = newId()) {
  const project = findProject(state, projectId);
  const step = project?.steps.find((st) => st.id === stepId);
  if (!step || step.done || hasStepTask(state, projectId, stepId) || state.day.tasks.length >= MAX_TASKS) return state;
  const task = { id, text: step.text.slice(0, 120), done: false, priority: step.priority, category: project.category, stepRef: stepRef(projectId, stepId) };
  return withTasks(state, [...state.day.tasks, task]);
}

/**
 * Bosses with every step done are defeated: they become trophies, and pay out XP (banked straight
 * away, into the project's category too), a count for titles, and one piece of loot.
 */
export function resolveDefeats(state) {
  const beaten = state.projects.filter(bosses.isDefeated);
  if (!beaten.length) return state;
  let { game } = state;
  let creatures = state.monsters;
  const trophies = [...state.trophies];
  for (const p of beaten) {
    const { max } = bosses.bossHp(p);
    const reward = bosses.rewardXp(max);
    const byCategory = { ...game.byCategory };
    if (p.category) byCategory[p.category] = (byCategory[p.category] ?? 0) + reward;
    const loot = bosses.lootFor(p.id, game.loot);
    game = {
      ...game,
      xp: game.xp + reward,
      byCategory,
      bossesDefeated: game.bossesDefeated + 1,
      loot: loot ? [...game.loot, loot] : game.loot,
    };
    trophies.push({ name: p.name, bossType: p.bossType, defeatedOn: state.day.date, hp: max });
    creatures = monsters.onBossDefeated(creatures, p.id, tasksDone(state));
  }
  const ids = new Set(beaten.map((p) => p.id));
  const next = {
    ...state,
    game,
    projects: state.projects.filter((p) => !ids.has(p.id)),
    trophies: trophies.slice(-bosses.LIMITS.trophies),
    monsters: creatures,
  };
  return unlinkTasks(next, (ref) => ids.has(ref.split(":")[0]));
}

/** What a change did to bosses, for messages: damage dealt and bosses defeated (with reward and loot). */
export function bossEvents(before, after) {
  const events = [];
  for (const p of before.projects) {
    const now = findProject(after, p.id);
    const was = bosses.bossHp(p).current;
    if (now) {
      const hp = bosses.bossHp(now);
      if (hp.current < was) events.push({ type: "hit", project: now, damage: was - hp.current, hp });
    }
  }
  const beaten = after.game.bossesDefeated - before.game.bossesDefeated;
  if (beaten > 0) {
    const newLoot = after.game.loot.filter((id) => !before.game.loot.includes(id));
    for (const t of after.trophies.slice(-beaten)) {
      events.push({ type: "defeat", trophy: t, xp: bosses.rewardXp(t.hp) });
    }
    for (const id of newLoot) events.push({ type: "loot", item: bosses.lootInfo(id) });
  }
  return events;
}

/** Wear a piece of loot (or take off a slot with null). Only owned items, in their own slot. */
export function equipItem(state, slot, lootId) {
  if (!state.hero || !bosses.SLOTS.includes(slot)) return state;
  if (lootId !== null && (!state.game.loot.includes(lootId) || bosses.lootInfo(lootId).slot !== slot)) return state;
  if ((state.hero.equipped[slot] ?? null) === lootId) return state;
  const equipped = { ...state.hero.equipped };
  if (lootId === null) delete equipped[slot];
  else equipped[slot] = lootId;
  return { ...state, hero: { ...state.hero, equipped } };
}

/**
 * Every system message for one change, in order: the fight (an encounter for a plain task, or a hit
 * on a boss), bosses defeated and loot, then XP, level, stats and titles. `taskId` is the task that
 * was just checked off, if any. Boss messages always show; the rest are Hero mode only.
 */
export function systemMessages(before, after, taskId = null) {
  const out = [];
  const task = taskId && after.day.tasks.find((t) => t.id === taskId);
  const checked = task?.done && !before.day.tasks.find((t) => t.id === taskId)?.done;
  const heroMode = after.skin === "hero" && Boolean(after.hero);
  const wasStep = Boolean(before.day.tasks.find((t) => t.id === taskId)?.stepRef);

  if (heroMode && checked && !wasStep) out.push({ type: "encounter", text: `${bosses.encounterFor(task.id)} defeated` });
  // Project news, in the words of the current skin (bosses, adventures, battles or plain projects).
  const theme = themeFor(after);
  for (const e of bossEvents(before, after)) {
    if (e.type === "hit") {
      const done = e.project.steps.filter((st) => st.done).length;
      const vars = { name: e.project.name, damage: e.damage, current: e.hp.current, max: e.hp.max, done, total: e.project.steps.length };
      out.push({ type: "hit", text: fill(theme.hit, vars) });
    }
    if (e.type === "defeat") out.push({ type: "defeat", text: fill(theme.defeat, { name: e.trophy.name, xp: e.xp }) });
    if (e.type === "loot" && theme.lootMessages) out.push({ type: "loot", text: `Loot: ${e.item.name}` });
  }
  if (heroMode) out.push(...hero.progressEvents(heroProgress(before), heroProgress(after)));
  if (after.skin === "pet" && after.pet) out.push(...petEvents(before, after));
  if (after.skin === "monster" && after.monsters) out.push(...monsterEvents(before, after));
  return out;
}

function levelOf(state) {
  return xp.levelInfo(totalXp(state)).level;
}

function petEvents(before, after) {
  const out = [];
  const [was, now] = [levelOf(before), levelOf(after)];
  if (now > was) out.push({ type: "level", text: `Level Up! You are now Level ${now}` });
  const [s0, s1] = [pet.stageFor(was), pet.stageFor(now)];
  if (s1.minLevel > s0.minLevel) {
    const what = s0.id === "egg" ? `${after.pet.name} hatched!` : `${after.pet.name} grew into a ${s1.name} ${pet.speciesInfo(after.pet.species).name}!`;
    out.push({ type: "title", text: what });
  }
  return out;
}

function monsterEvents(before, after) {
  const out = [];
  const [was, now] = [levelOf(before), levelOf(after)];
  if (now > was) out.push({ type: "level", text: `Level Up! You are now Level ${now}` });
  const old = before.monsters ?? { team: [], eggs: [] };
  for (const c of after.monsters.team) {
    const prev = old.team.find((o) => o.id === c.id);
    if (!prev) {
      if (old.eggs.some((e) => e.id.slice(1) === c.id.slice(1))) out.push({ type: "title", text: `Egg hatched: ${monsters.speciesName(c)}!` });
    } else if (monsters.stageOf(c) > monsters.stageOf(prev)) {
      out.push({ type: "title", text: `${monsters.displayName(prev)} evolved into ${monsters.speciesName(c)}!` });
    }
  }
  for (const e of after.monsters.eggs) {
    if (!old.eggs.some((o) => o.id === e.id)) out.push({ type: "loot", text: "Found a creature egg!" });
  }
  return out;
}

// ---- v4: skins (Pet and Monster mode; the rules are in pet.js and monsters.js) ----

/** Everything that follows automatically from a change: titles earned, eggs hatched. */
export function settle(state) {
  let next = unlockTitles(state);
  const hatched = monsters.hatchEggs(next.monsters, tasksDone(next));
  if (hatched !== next.monsters) next = { ...next, monsters: hatched };
  return next;
}

export function setSkin(state, skin) {
  if (!SKINS.includes(skin) || state.skin === skin) return state;
  return { ...state, skin };
}

/** Adopt or edit the pet. Invalid input: unchanged. */
export function savePet(state, fields) {
  const made = pet.createPet(fields);
  return made ? { ...state, pet: made } : state;
}

/** Pet mode: stage from level, mood from recent days. */
export function petStatus(state) {
  const today = state.day.date;
  const last = state.completedDays.at(-1);
  const daysSinceTop3 = last ? bosses.daysBetween(last, today) : null;
  const level = levelOf(state);
  return {
    level,
    stage: pet.stageFor(level),
    mood: pet.moodFor({ daysSinceTop3, streak: streak(state, today) }),
  };
}

/** Monster mode: pick a starter. Only once. */
export function startMonsters(state, line, id = newId()) {
  if (state.monsters) return state;
  const made = monsters.createTeam(line, id);
  return made ? { ...state, monsters: made } : state;
}

export function setActiveCreature(state, id) {
  const m = state.monsters;
  if (!m || m.active === id || !m.team.some((c) => c.id === id)) return state;
  return { ...state, monsters: { ...m, active: id } };
}

export function renameCreature(state, id, nickname) {
  const m = state.monsters;
  const name = nickname.trim().slice(0, monsters.NAME_MAX);
  if (!m || !m.team.some((c) => c.id === id && c.nickname !== name)) return state;
  return { ...state, monsters: { ...m, team: m.team.map((c) => (c.id === id ? { ...c, nickname: name } : c)) } };
}

// ---- Todoist (the API calls are in todoist-api.js; these are the rules, with no network) ----
//
// Linked items carry the Todoist task's id as `todoistId`: today's tasks pulled from Todoist,
// and the steps of a project imported from Todoist. Done-state goes both ways:
//   - here → Todoist: after a change, todoistChanges(before, after) lists the ids to close/reopen;
//   - Todoist → here: mergeTodoistToday / mergeTodoistProject apply what the API returned.

const TODOIST_ID = /^[A-Za-z0-9_-]{1,24}$/; // Todoist ids are ~16 characters
const MAX_TODOIST_SKIP = 20;
const isTodoistId = (id) => typeof id === "string" && TODOIST_ID.test(id);
const isOptionalTodoistId = (id) => id === undefined || isTodoistId(id);

/** Todoist's priority is 4 (urgent) to 1 (normal); ours is p1 (urgent) to p4. */
export function fromTodoistPriority(p) {
  return Number.isInteger(p) && p >= 1 && p <= 4 ? 5 - p : DEFAULT_PRIORITY;
}

function skipTodoist(state, todoistId) {
  const skip = state.day.todoistSkip ?? [];
  if (skip.includes(todoistId)) return state;
  return { ...state, day: { ...state.day, todoistSkip: [...skip, todoistId].slice(-MAX_TODOIST_SKIP) } };
}

/** Every Todoist-linked item's done-state, by Todoist id. */
function todoistDone(state) {
  const done = new Map();
  for (const t of state.day.tasks) if (t.todoistId) done.set(t.todoistId, t.done);
  for (const p of state.projects) for (const st of p.steps) if (st.todoistId) done.set(st.todoistId, st.done);
  return done;
}

/** What to send to Todoist after a change here: [{ id, done }] for each linked item that flipped. */
export function todoistChanges(before, after) {
  if (!before || !after) return [];
  const was = todoistDone(before);
  const out = [];
  for (const [id, done] of todoistDone(after)) if (was.has(id) && was.get(id) !== done) out.push({ id, done });
  return out;
}

/**
 * Apply Todoist's "today | overdue" list (active tasks: [{ id, content, priority }]).
 * - New ones join today's list (if there's room and they weren't deleted here today).
 * - Linked tasks done here but still open in Todoist are returned in `close` (a push that failed).
 * - Linked open tasks Todoist no longer lists are returned in `missing`: the caller asks Todoist
 *   whether each was completed or moved, then calls resolveTodoistMissing.
 */
export function mergeTodoistToday(state, remote) {
  const active = new Map(remote.filter((t) => isTodoistId(t.id)).map((t) => [t.id, t]));
  const skip = new Set(state.day.todoistSkip ?? []);
  const linked = new Set(state.day.tasks.filter((t) => t.todoistId).map((t) => t.todoistId));
  const close = state.day.tasks.filter((t) => t.todoistId && t.done && active.has(t.todoistId)).map((t) => t.todoistId);
  const missing = state.day.tasks.filter((t) => t.todoistId && !t.done && !active.has(t.todoistId)).map((t) => t.todoistId);
  const tasks = [...state.day.tasks];
  for (const t of active.values()) {
    if (linked.has(t.id) || skip.has(t.id) || tasks.length >= MAX_TASKS) continue;
    const text = String(t.content ?? "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!text) continue;
    tasks.push({ id: newId(), text, done: false, priority: fromTodoistPriority(t.priority), category: null, todoistId: t.id });
  }
  const next = tasks.length === state.day.tasks.length ? state : withTasks(state, tasks);
  return { state: next, close, missing };
}

/** Results for `missing` ids: { id: "done" | "moved" }. Done ones are checked off; moved ones leave today. */
export function resolveTodoistMissing(state, results) {
  let next = state;
  for (const [todoistId, status] of Object.entries(results)) {
    const task = next.day.tasks.find((t) => t.todoistId === todoistId && !t.done);
    if (!task) continue;
    if (status === "done") next = toggleTask(next, task.id);
    if (status === "moved") next = withTasks(next, next.day.tasks.filter((t) => t.id !== task.id));
  }
  return next;
}

/** Is this Todoist project already imported? */
export function hasTodoistProject(state, todoistProjectId) {
  return state.projects.some((p) => p.todoistId === todoistProjectId);
}

/**
 * Import a Todoist project as a project (boss): its open tasks become steps, linked by id.
 * `tasks` are [{ id, content, priority }]; at most the step limit are taken.
 */
export function importTodoistProject(state, { id: todoistProjectId, name }, tasks, id = newId()) {
  if (!isTodoistId(todoistProjectId) || hasTodoistProject(state, todoistProjectId)) return state;
  let next = addProject(state, String(name ?? ""), id);
  if (next === state) return state;
  next = updateProject(next, id, (p) => ({ ...p, todoistId: todoistProjectId }));
  for (const t of tasks.filter((t) => isTodoistId(t.id)).slice(0, bosses.LIMITS.steps)) {
    const text = String(t.content ?? "").replace(/\s+/g, " ").trim().slice(0, bosses.LIMITS.stepLength);
    if (!text) continue;
    next = updateProject(next, id, (p) => ({
      ...p,
      steps: [...p.steps, { id: newId(), text, done: false, priority: fromTodoistPriority(t.priority), todoistId: t.id }],
    }));
  }
  return next;
}

/**
 * Apply a Todoist project's active task ids to its imported project: linked steps Todoist no
 * longer has open are done (that can defeat the boss). Returns ids done here but open there.
 */
export function mergeTodoistProject(state, projectId, activeIds) {
  const project = findProject(state, projectId);
  if (!project) return { state, close: [] };
  const active = new Set(activeIds);
  const close = project.steps.filter((st) => st.todoistId && st.done && active.has(st.todoistId)).map((st) => st.todoistId);
  let next = state;
  for (const st of project.steps) {
    if (st.todoistId && !st.done && !active.has(st.todoistId)) next = setStepDone(next, projectId, st.id, true);
  }
  return { state: next, close };
}

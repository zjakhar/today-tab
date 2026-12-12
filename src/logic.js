// Pure state logic for Today Tab. No DOM or chrome.* APIs here, so it can be unit-tested in Node.
// Every function returns a new state object instead of mutating the one it was given.

export const STATE_VERSION = 1;
export const FOCUS_COUNT = 3; // the first 3 tasks are today's Top 3; only they count for the streak
export const MAX_TASKS = 10;
const MAX_HISTORY_DAYS = 400;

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
  };
}

// Each entry upgrades a state from version N to N + 1. Add one whenever the shape changes.
const MIGRATIONS = {};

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
    completedDays.every((d) => typeof d === "string" && DATE_KEY.test(d))
  );
}

/**
 * If the stored day isn't today, start a new day that carries over the last day's unfinished
 * tasks, in order (so unfinished Top 3 tasks stay on top). Finished tasks are dropped. A carried
 * task loses its eventId: that event belonged to the old day. History and streak are kept; the old
 * day was already counted (or not) as its tasks were checked off.
 */
export function startDay(state, today = dateKey()) {
  if (state.day.date === today) return state;
  const carried = state.day.tasks
    .filter((t) => !t.done)
    .map(({ eventId, ...task }) => task)
    .slice(0, MAX_TASKS);
  return { ...state, day: { date: today, tasks: carried } };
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
 * Append a task. Pass { eventId } when it comes from a calendar event; the same event can't be
 * added twice while its task is on the list.
 */
export function addTask(state, text, id = newId(), { eventId } = {}) {
  const clean = text.trim();
  if (!clean || state.day.tasks.length >= MAX_TASKS) return state;
  if (eventId !== undefined && hasEventTask(state, eventId)) return state;
  const task = { id, text: clean, done: false };
  if (eventId !== undefined) task.eventId = eventId;
  return withTasks(state, [...state.day.tasks, task]);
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

/** Change a task's text. Empty text removes the task. */
export function editTask(state, id, text) {
  const clean = text.trim();
  if (!clean) return removeTask(state, id);
  const task = state.day.tasks.find((t) => t.id === id);
  if (!task || task.text === clean) return state; // no change: same object, so nothing re-renders
  return withTasks(
    state,
    state.day.tasks.map((t) => (t.id === id ? { ...t, text: clean } : t))
  );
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

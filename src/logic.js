// Pure state logic for Today Tab. No DOM or chrome.* APIs here, so it can be unit-tested in Node.
// Every function returns a new state object instead of mutating the one it was given.

export const STATE_VERSION = 1;
export const MAX_TASKS = 3;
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
    typeof task.done === "boolean"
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

/** If the stored day isn't today, start a fresh, empty day. History and streak are kept. */
export function startDay(state, today = dateKey()) {
  if (state.day.date === today) return state;
  return { ...state, day: { date: today, tasks: [] } };
}

export function isDayComplete(day) {
  return day.tasks.length === MAX_TASKS && day.tasks.every((t) => t.done);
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

export function addTask(state, text, id = newId()) {
  const clean = text.trim();
  if (!clean || state.day.tasks.length >= MAX_TASKS) return state;
  return withTasks(state, [...state.day.tasks, { id, text: clean, done: false }]);
}

/** Change a task's text. Empty text removes the task. */
export function editTask(state, id, text) {
  const clean = text.trim();
  if (!clean) return removeTask(state, id);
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

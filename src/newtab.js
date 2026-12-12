// UI layer: reads state, renders it, turns user actions into logic.js calls, saves.
// All rules (what counts as done, streaks, day rollover) live in logic.js.

import * as logic from "./logic.js";
import * as storage from "./storage.js";
import { initCalendar, renderCalendar } from "./calendar-view.js";

const els = {
  greeting: document.getElementById("greeting"),
  date: document.getElementById("date"),
  tasks: document.getElementById("tasks"),
  extra: document.getElementById("extra"),
  extraTasks: document.getElementById("extra-tasks"),
  progress: document.getElementById("progress"),
  doneMessage: document.getElementById("done-message"),
  streak: document.getElementById("streak"),
};

let state;
let focusAddInput = false;
let focusTaskId = null; // after Alt+↑/↓, keep the cursor in the task that moved
let drag = null; // { id, row, target } while a task is being dragged

async function commit(next) {
  if (next === state) return;
  state = next;
  render();
  await storage.save(state);
}

function greetingFor(hour) {
  if (hour < 12) return "Good morning";
  if (hour < 18) return "Good afternoon";
  return "Good evening";
}

function iconButton(className, symbol, label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.textContent = symbol;
  button.setAttribute("aria-label", label);
  button.title = label;
  button.addEventListener("click", onClick);
  return button;
}

// ---- Drag and drop (pointer events, so it works with mouse, pen and touch) ----

const taskRows = () => [...document.querySelectorAll(".task[data-id]")];

function clearDropMarks() {
  for (const row of document.querySelectorAll(".drop-before, .drop-after")) {
    row.classList.remove("drop-before", "drop-after");
  }
}

// A press doesn't become a drag until the pointer moves DRAG_THRESHOLD px, so a plain click
// still edits the text. On the text itself only a mostly-vertical move counts as a drag;
// a sideways move there is text selection.
const DRAG_THRESHOLD = 5;
let pending = null; // { id, x, y, onText } between pointerdown and the drag starting

function onRowPointerDown(e, id) {
  if (e.button !== 0 || drag || pending) return;
  if (e.target.closest("input[type='checkbox'], button")) return; // those are just clicks
  // On touch screens only the handle drags, so swiping over a task still scrolls the page.
  if (e.pointerType === "touch" && !e.target.closest(".drag-handle")) return;

  const onText = e.target.classList.contains("task-text");
  if (!onText) e.preventDefault(); // grabbing the card's edge or handle: no text selection

  pending = { id, x: e.clientX, y: e.clientY, onText };
  window.addEventListener("pointermove", onPendingMove);
  window.addEventListener("pointerup", clearPending);
  window.addEventListener("pointercancel", clearPending);
}

function clearPending() {
  pending = null;
  window.removeEventListener("pointermove", onPendingMove);
  window.removeEventListener("pointerup", clearPending);
  window.removeEventListener("pointercancel", clearPending);
}

function onPendingMove(e) {
  const dx = Math.abs(e.clientX - pending.x);
  const dy = Math.abs(e.clientY - pending.y);
  if (pending.onText) {
    if (dx > DRAG_THRESHOLD && dx >= dy) return clearPending(); // selecting text: leave it alone
    if (dy < DRAG_THRESHOLD) return;
  } else if (Math.max(dx, dy) < DRAG_THRESHOLD) {
    return;
  }
  const { id } = pending;
  clearPending();
  window.getSelection()?.removeAllRanges();
  startDrag(id);
  if (drag) onDragMove(e);
}

function startDrag(id) {
  // Save any half-typed edit first. That re-renders, so look the row up afterwards.
  if (document.activeElement?.closest?.(".tasks")) document.activeElement.blur();
  const row = document.querySelector(`.task[data-id="${CSS.escape(id)}"]`);
  if (!row) return;

  drag = { id, row, target: null };
  row.classList.add("dragging");
  document.body.classList.add("is-dragging");
  window.addEventListener("pointermove", onDragMove);
  window.addEventListener("pointerup", onDrop);
  window.addEventListener("pointercancel", cancelDrag);
  window.addEventListener("keydown", onDragKey);
}

/** The drop position is how many of the *other* rows sit above the pointer. */
function onDragMove(e) {
  const others = taskRows().filter((r) => r !== drag.row);
  let index = others.findIndex((r) => {
    const box = r.getBoundingClientRect();
    return e.clientY < box.top + box.height / 2;
  });
  if (index === -1) index = others.length;
  drag.target = index;

  clearDropMarks();
  if (index < others.length) others[index].classList.add("drop-before");
  else if (others.length > 0) others[others.length - 1].classList.add("drop-after");
}

function endDrag(apply) {
  const { id, target } = drag;
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", onDrop);
  window.removeEventListener("pointercancel", cancelDrag);
  window.removeEventListener("keydown", onDragKey);
  document.body.classList.remove("is-dragging");
  drag = null;

  const next = apply && target !== null ? logic.moveTaskTo(state, id, target) : state;
  if (next === state) render(); // nothing moved: just clear the drag styling
  else commit(next);
}

const onDrop = () => endDrag(true);
const cancelDrag = () => endDrag(false);
const onDragKey = (e) => {
  if (e.key === "Escape") endDrag(false);
};

// ---- Rows ----

function taskRow(task) {
  const li = document.createElement("li");
  li.className = "task" + (task.done ? " done" : "");
  li.dataset.id = task.id;
  li.addEventListener("pointerdown", (e) => onRowPointerDown(e, task.id));

  // The whole card drags; the handle is the visual hint, and the drag target on touch screens.
  const handle = document.createElement("span");
  handle.className = "drag-handle";
  handle.textContent = "⋮⋮";
  handle.title = "Drag to reorder (or Alt+↑ / Alt+↓ while editing)";
  handle.setAttribute("aria-hidden", "true"); // keyboard users get Alt+arrows instead

  const check = document.createElement("input");
  check.type = "checkbox";
  check.checked = task.done;
  check.setAttribute("aria-label", `Mark "${task.text}" done`);
  check.addEventListener("change", () => commit(logic.toggleTask(state, task.id)));

  const text = document.createElement("input");
  text.type = "text";
  text.className = "task-text";
  text.value = task.text;
  text.maxLength = 120;
  text.setAttribute("aria-label", "Task. Alt+Up or Alt+Down moves it.");
  text.setAttribute("aria-keyshortcuts", "Alt+ArrowUp Alt+ArrowDown");
  // editTask returns the same state when nothing changed, so a blur with no edit does nothing.
  text.addEventListener("blur", () => commit(logic.editTask(state, task.id, text.value)));
  text.addEventListener("keydown", (e) => {
    if (e.key === "Enter") text.blur();
    if (e.key === "Escape") {
      text.value = task.text;
      text.blur();
    }
    // Alt+↑ / Alt+↓: save the text and move one step, in one commit, keeping the cursor here.
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const edited = logic.editTask(state, task.id, text.value);
      focusTaskId = task.id;
      commit(logic.moveTask(edited, task.id, e.key === "ArrowUp" ? -1 : 1));
    }
  });

  const remove = iconButton("remove", "×", `Remove "${task.text}"`, () => commit(logic.removeTask(state, task.id)));

  li.append(handle, check, text, remove);
  return li;
}

function addRow(index) {
  const li = document.createElement("li");
  li.className = "task add";

  const input = document.createElement("input");
  input.type = "text";
  input.className = "task-text";
  input.maxLength = 120;
  input.placeholder =
    index === 0
      ? "What's the most important thing today?"
      : index < logic.FOCUS_COUNT
        ? "Add another task"
        : "Add something else for today";
  input.setAttribute("aria-label", "New task");
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && input.value.trim()) {
      focusAddInput = true;
      commit(logic.addTask(state, input.value));
    }
  });

  li.append(input);
  return li;
}

function render() {
  if (drag) return; // a re-render mid-drag would pull the row out from under the pointer; endDrag renders
  const now = new Date();
  els.greeting.textContent = greetingFor(now.getHours());
  els.date.textContent = now.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  // Top 3 in the first list, everything after in "Also today". The add row goes wherever the
  // next task would land.
  const { tasks } = state.day;
  const rows = tasks.map(taskRow);
  if (tasks.length < logic.MAX_TASKS) rows.push(addRow(tasks.length));
  els.tasks.replaceChildren(...rows.slice(0, logic.FOCUS_COUNT));
  els.extraTasks.replaceChildren(...rows.slice(logic.FOCUS_COUNT));
  els.extra.hidden = rows.length <= logic.FOCUS_COUNT;

  if (focusAddInput) {
    focusAddInput = false;
    document.querySelector(".add input")?.focus();
  }
  if (focusTaskId) {
    const input = document.querySelector(`.task[data-id="${CSS.escape(focusTaskId)}"] .task-text`);
    focusTaskId = null;
    if (input) {
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }
  }

  const focusDone = logic.focusTasks(state.day).filter((t) => t.done).length;
  els.progress.textContent = `${focusDone}/${logic.FOCUS_COUNT}`;
  els.doneMessage.hidden = !logic.isDayComplete(state.day);

  renderCalendar(); // event "+" buttons depend on which events are already on the list

  const days = logic.streak(state);
  els.streak.textContent = days === 0 ? "Start a streak today" : `${days}-day streak`;
  els.streak.classList.toggle("active", days > 0);
}

/**
 * The "Open calendar" menu is a native <details>, so it already opens and closes with a click,
 * Enter or Space. Add the two things a menu should also do: close on Escape (focus back on the
 * button) and on a click anywhere else.
 */
function setupCalendarMenu() {
  const menu = document.querySelector(".calendar-menu");
  document.addEventListener("click", (e) => {
    if (menu.open && !menu.contains(e.target)) menu.open = false;
  });
  menu.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && menu.open) {
      menu.open = false;
      menu.querySelector("summary").focus();
    }
  });
}

/** Roll over to a new day if the date changed while this tab was open. */
function checkDay() {
  commit(logic.startDay(state, logic.dateKey()));
}

async function init() {
  state = logic.migrate(await storage.load());
  const today = logic.startDay(state, logic.dateKey());
  state = null; // force the first commit to save, so a migrated or new state is persisted
  commit(today); // renders now; the (batched) save finishes in the background. Don't wait for it.

  // Another new tab changed the data: pick it up, unless the user is mid-edit here.
  storage.onExternalChange((incoming) => {
    state = logic.migrate(incoming);
    const editing = document.activeElement?.closest?.(".tasks");
    if (!editing) render();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) storage.flush(); // write any batched save before the tab goes away
    else checkDay();
  });
  window.addEventListener("pagehide", () => storage.flush()); // closed or reloaded
  setupCalendarMenu();
  setInterval(checkDay, 60_000);

  // Tasks are already on screen; the calendar fills in on its own and never blocks them.
  initCalendar(document.getElementById("calendar"), {
    isAdded: (eventKey) => logic.hasEventTask(state, eventKey),
    canAdd: () => state.day.tasks.length < logic.MAX_TASKS,
    add: (event) =>
      commit(logic.addTask(state, event.title.slice(0, 120), undefined, { eventId: event.key })),
  });
}

init();

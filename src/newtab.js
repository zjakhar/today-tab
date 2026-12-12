// UI layer: reads state, renders it, turns user actions into logic.js calls, saves.
// All rules (what counts as done, streaks, day rollover) live in logic.js.

import * as logic from "./logic.js";
import * as storage from "./storage.js";
import { initCalendar } from "./calendar-view.js";

const els = {
  greeting: document.getElementById("greeting"),
  date: document.getElementById("date"),
  tasks: document.getElementById("tasks"),
  progress: document.getElementById("progress"),
  doneMessage: document.getElementById("done-message"),
  streak: document.getElementById("streak"),
};

let state;
let focusAddInput = false;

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

function taskRow(task) {
  const li = document.createElement("li");
  li.className = "task" + (task.done ? " done" : "");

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
  text.setAttribute("aria-label", "Task");
  const save = () => {
    if (text.value.trim() !== task.text) commit(logic.editTask(state, task.id, text.value));
  };
  text.addEventListener("blur", save);
  text.addEventListener("keydown", (e) => {
    if (e.key === "Enter") text.blur();
    if (e.key === "Escape") {
      text.value = task.text;
      text.blur();
    }
  });

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "remove";
  remove.textContent = "×";
  remove.setAttribute("aria-label", `Remove "${task.text}"`);
  remove.addEventListener("click", () => commit(logic.removeTask(state, task.id)));

  li.append(check, text, remove);
  return li;
}

function addRow(index) {
  const li = document.createElement("li");
  li.className = "task add";

  const input = document.createElement("input");
  input.type = "text";
  input.className = "task-text";
  input.maxLength = 120;
  input.placeholder = index === 0 ? "What's the most important thing today?" : "Add another task";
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
  const now = new Date();
  els.greeting.textContent = greetingFor(now.getHours());
  els.date.textContent = now.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });

  const { tasks } = state.day;
  const rows = tasks.map(taskRow);
  if (tasks.length < logic.MAX_TASKS) rows.push(addRow(tasks.length));
  els.tasks.replaceChildren(...rows);

  if (focusAddInput) {
    focusAddInput = false;
    els.tasks.querySelector(".add input")?.focus();
  }

  const doneCount = tasks.filter((t) => t.done).length;
  els.progress.textContent = `${doneCount}/${logic.MAX_TASKS}`;
  els.doneMessage.hidden = !logic.isDayComplete(state.day);

  const days = logic.streak(state);
  els.streak.textContent = days === 1 ? "1-day streak" : `${days}-day streak`;
  els.streak.classList.toggle("active", days > 0);
}

/** Roll over to a new day if the date changed while this tab was open. */
function checkDay() {
  commit(logic.startDay(state, logic.dateKey()));
}

async function init() {
  state = logic.migrate(await storage.load());
  const today = logic.startDay(state, logic.dateKey());
  state = null; // force the first commit to save, so a migrated or new state is persisted
  await commit(today);

  // Another new tab changed the data: pick it up, unless the user is mid-edit here.
  storage.onExternalChange((incoming) => {
    state = logic.migrate(incoming);
    if (!els.tasks.contains(document.activeElement)) render();
  });

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkDay();
  });
  setInterval(checkDay, 60_000);

  // Tasks are already on screen; the calendar fills in on its own and never blocks them.
  initCalendar(document.getElementById("calendar"));
}

init();

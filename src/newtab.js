// UI layer: reads state, renders it, turns user actions into logic.js calls, saves.
// All rules (what counts as done, streaks, day rollover) live in logic.js.

import * as logic from "./logic.js";
import * as storage from "./storage.js";
import * as xp from "./xp.js";
import * as hero from "./hero.js";
import { portrait } from "./portrait.js";
import { showSystemMessages } from "./popups.js";
import * as bosses from "./bosses.js";
import { bossArt } from "./boss-art.js";
import { petArt, monsterArt } from "./creature-art.js";
import * as monsters from "./monsters.js";
import { themeFor, fill } from "./themes.js";
import { initFocusTimer } from "./focus-timer.js";
import { createTodoistSync } from "./todoist-sync.js";
import { initCalendar, renderCalendar } from "./calendar-view.js";
import { initBookmarks } from "./bookmarks-view.js";

const els = {
  greeting: document.getElementById("greeting"),
  date: document.getElementById("date"),
  tasks: document.getElementById("tasks"),
  extra: document.getElementById("extra"),
  extraTasks: document.getElementById("extra-tasks"),
  progress: document.getElementById("progress"),
  doneMessage: document.getElementById("done-message"),
  streak: document.getElementById("streak"),
  taskSection: document.getElementById("task-section"),
  updateNotice: document.getElementById("update-notice"),
  level: document.getElementById("level"),
  levelNumber: document.getElementById("level-number"),
  xpBar: document.getElementById("xp-bar"),
  xpText: document.getElementById("xp-text"),
  xpGain: document.getElementById("xp-gain"),
  heroBadge: document.getElementById("hero-badge"),
  createHero: document.getElementById("create-hero"),
  bossFights: document.getElementById("boss-fights"),
  bossList: document.getElementById("boss-list"),
  bossesHeading: document.getElementById("bosses-heading"),
};

let state;
let focusAddInput = false;
let focusTaskId = null; // after Alt+↑/↓, keep the cursor in the task that moved
let drag = null; // { id, row, target } while a task is being dragged
let openMenuTaskId = null; // the task whose priority/category menu is open
let focusMenuValue = null; // after picking an option, keep focus on it ("p:1", "c:fitness")
let readOnly = false; // sync holds data from a newer version: show nothing, change nothing
let focusTimer = null; // the focus row; refreshed after every render

// Todoist: today's tasks come in; check-offs here go out. Errors show as a quiet footer link.
const todoist = createTodoistSync({
  getState: () => state,
  apply: (next) => {
    if (readOnly || next === state) return;
    const before = state;
    commit(next, { fromTodoist: true });
    if (logic.totalXp(state) > logic.totalXp(before)) showSystemMessages(logic.systemMessages(before, state));
  },
  onError: showTodoistError,
});

function showTodoistError(e) {
  const link = document.getElementById("todoist-status");
  link.textContent = "Todoist: sync failed";
  link.title = e?.message ?? "";
  link.hidden = false;
}

function syncTodoist(options) {
  if (readOnly) return;
  document.getElementById("todoist-status").hidden = true;
  todoist.sync(options);
}

/** fromTodoist: the change came from Todoist, so it isn't pushed back there. */
async function commit(next, { fromTodoist = false } = {}) {
  if (readOnly || next === state) return;
  const before = state;
  state = logic.settle(next); // what follows from this change: titles earned, eggs hatched
  render();
  focusTimer?.refresh();
  if (before && !fromTodoist) todoist.pushChanges(before, state).catch(showTodoistError);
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
  if (e.target.closest("input[type='checkbox'], button, .task-menu")) return; // those are just clicks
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

// ---- Priority and category ----

function describeTags(task) {
  const parts = [];
  if (task.priority !== logic.DEFAULT_PRIORITY) parts.push(logic.priorityInfo(task.priority).name);
  if (task.category) parts.push(logic.categoryInfo(task.category).label);
  return parts.length ? parts.join(", ") : "No priority or category";
}

/** Shows the task's priority and category as pills; opens the menu to change them. */
function tagsButton(task) {
  const open = openMenuTaskId === task.id;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "task-tags";
  button.setAttribute("aria-haspopup", "true");
  button.setAttribute("aria-expanded", String(open));
  const label = `Priority and category: ${describeTags(task)}`;
  button.setAttribute("aria-label", label);
  button.title = label;

  if (task.priority !== logic.DEFAULT_PRIORITY) {
    button.append(pill(`pill priority-${task.priority}`, logic.priorityInfo(task.priority).label));
  }
  if (task.category) button.append(pill("pill category", logic.categoryInfo(task.category).label));
  if (!button.childElementCount) button.append(pill("tag-icon", "⚑")); // shown on hover

  button.addEventListener("click", () => {
    openMenuTaskId = open ? null : task.id;
    focusMenuValue = open ? null : `p:${task.priority}`;
    render();
    if (open) focusTagsButton(task.id);
  });
  return button;
}

function pill(className, text) {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = text;
  return span;
}

function focusTagsButton(id) {
  document.querySelector(`.task[data-id="${CSS.escape(id)}"] .task-tags`)?.focus();
}

function closeTagMenu({ refocus = false } = {}) {
  if (!openMenuTaskId) return;
  const id = openMenuTaskId;
  openMenuTaskId = null;
  render();
  if (refocus) focusTagsButton(id);
}

function optionButton(task, value, label, pressed, onPick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "menu-option";
  button.textContent = label;
  button.dataset.value = value;
  button.setAttribute("aria-pressed", String(pressed));
  button.addEventListener("click", () => {
    focusMenuValue = value;
    commit(onPick());
  });
  return button;
}

/** The open menu: priority and category, picked with clicks or Tab + Enter. Stays open while picking. */
function tagMenu(task) {
  const menu = document.createElement("div");
  menu.className = "task-menu";
  menu.setAttribute("role", "group");
  menu.setAttribute("aria-label", `Priority and category for "${task.text}"`);

  const priorities = document.createElement("div");
  priorities.className = "menu-options";
  for (const p of logic.PRIORITIES) {
    priorities.append(
      optionButton(task, `p:${p.id}`, p.label, task.priority === p.id, () => logic.setPriority(state, task.id, p.id))
    );
  }

  const categories = document.createElement("div");
  categories.className = "menu-options";
  for (const c of [{ id: null, label: "None" }, ...logic.CATEGORIES]) {
    categories.append(
      optionButton(task, `c:${c.id}`, c.label, task.category === c.id, () => logic.setCategory(state, task.id, c.id))
    );
  }

  menu.append(pill("menu-heading", "Priority"), priorities, pill("menu-heading", "Category"), categories);
  menu.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      closeTagMenu({ refocus: true });
    }
  });
  return menu;
}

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
  check.addEventListener("change", () => {
    const next = logic.settle(logic.toggleTask(state, task.id));
    // System messages: boss hits and defeats always; in Hero mode also encounters, XP, levels,
    // stats and titles. Without a hero, XP shows as the small note by the bar instead.
    showSystemMessages(logic.systemMessages(state, next, task.id));
    if (!state.hero) {
      showXpGain(logic.totalXp(state), logic.totalXp(next), logic.todayXp(next).topThree > logic.todayXp(state).topThree);
    }
    commit(next);
  });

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

  const parts = [handle, check, text];
  const project = task.stepRef && state.projects.find((p) => p.id === task.stepRef.split(":")[0]);
  if (project) {
    const mark = document.createElement("span");
    mark.className = "step-mark";
    const bossy = themeFor(state).art;
    mark.textContent = bossy ? "⚔" : "◆";
    mark.classList.toggle("bossy", bossy);
    mark.title = bossy ? `A step of "${project.name}": finishing it hits the boss` : `A step of "${project.name}"`;
    mark.setAttribute("aria-label", `Step of ${project.name}`);
    mark.setAttribute("role", "img");
    parts.push(mark);
  }
  li.append(...parts, tagsButton(task), remove);
  if (openMenuTaskId === task.id) {
    li.classList.add("menu-open");
    li.append(tagMenu(task));
  }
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
  input.setAttribute("aria-label", "New task. Type p1 to p3 for priority, or a # category such as #fitness.");
  input.title = "Tip: add p1–p3 for priority and #fitness, #learning, #social, #planning or #health";
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && input.value.trim()) {
      focusAddInput = true;
      commit(logic.addTask(state, input.value));
    }
  });

  li.append(input);
  return li;
}

function renderHeader() {
  const now = new Date();
  els.greeting.textContent = greetingFor(now.getHours());
  els.date.textContent = now.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
}

function render() {
  if (drag) return; // a re-render mid-drag would pull the row out from under the pointer; endDrag renders
  renderHeader();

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
  if (openMenuTaskId && !tasks.some((t) => t.id === openMenuTaskId)) openMenuTaskId = null;
  if (openMenuTaskId && focusMenuValue) {
    document.querySelector(`.task-menu [data-value="${CSS.escape(focusMenuValue)}"]`)?.focus();
    focusMenuValue = null;
  }

  const focusDone = logic.focusTasks(state.day).filter((t) => t.done).length;
  els.progress.textContent = `${focusDone}/${logic.FOCUS_COUNT}`;
  els.doneMessage.hidden = !logic.isDayComplete(state.day);

  renderCalendar(); // event "+" buttons depend on which events are already on the list

  renderLevel();
  renderBosses();

  const days = logic.streak(state);
  els.streak.textContent = days === 0 ? "Start a streak today" : `${days}-day streak`;
  els.streak.classList.toggle("active", days > 0);
}

/**
 * Active projects, compact, in the current skin's style: bosses with HP (Hero, Monster), or plain
 * progress toward done (Plain, Pet). Hidden until the first project.
 */
function renderBosses() {
  const { projects } = state;
  const theme = themeFor(state);
  els.bossFights.hidden = projects.length === 0;
  els.bossesHeading.textContent = theme.section;
  els.bossFights.classList.toggle("as-progress", theme.meter === "progress");
  els.bossList.replaceChildren(
    ...projects.map((p) => {
      const hp = bosses.bossHp(p);
      const stale = bosses.isRaging(p, state.day.date);
      const days = bosses.daysBetween(p.touchedOn, state.day.date);
      const done = p.steps.filter((st) => st.done).length;
      const li = document.createElement("li");
      li.className = "boss-line" + (stale ? " raging" : "");
      const name = document.createElement("a");
      name.href = "projects.html";
      name.className = "boss-line-name";
      name.textContent = p.name;
      const bar = document.createElement("progress");
      bar.className = "hp-bar";
      bar.max = Math.max(hp.max, 1);
      const text = document.createElement("span");
      text.className = "hp-text";
      const staleNote = stale ? ` · ${fill(theme.staleShort, { days })}` : "";
      if (theme.meter === "hp") {
        bar.value = hp.current;
        bar.setAttribute("aria-label", `${p.name}: ${hp.current} of ${hp.max} HP left${stale ? ", restless" : ""}`);
        text.textContent = `${hp.current} HP${staleNote}`;
      } else {
        bar.value = hp.max - hp.current; // how far along, weighted by how hard each step is
        bar.setAttribute("aria-label", `${p.name}: ${done} of ${p.steps.length} steps done${stale ? `, untouched for ${days} days` : ""}`);
        text.textContent = `${done}/${p.steps.length} steps${staleNote}`;
      }
      const parts = theme.art ? [bossArt(p.bossType, { size: 30, raging: stale })] : [];
      li.append(...parts, name, bar, text);
      return li;
    })
  );
}

// The companion next to the XP bar, by skin. Without one yet, a link to make one.
const COMPANIONS = {
  plain: { link: "Choose a mode", href: "settings.html" },
  hero: {
    link: "Create your hero", href: "hero.html", title: "Open your character sheet",
    get: (s) => s.hero && { art: portrait(s.hero, 32), name: s.hero.name },
  },
  pet: {
    link: "Adopt your pet", href: "pet.html", title: "Visit your pet",
    get: (s) => {
      if (!s.pet) return null;
      const status = logic.petStatus(s);
      return { art: petArt(s.pet, status, 32), name: s.pet.name, label: `${s.pet.name}, ${status.mood}` };
    },
  },
  monster: {
    link: "Choose your first creature", href: "monsters.html", title: "See your team",
    get: (s) => {
      const c = s.monsters?.team.find((x) => x.id === s.monsters.active);
      return c && { art: monsterArt(c, 32), name: monsters.displayName(c) };
    },
  },
};

function renderCompanion() {
  const kind = COMPANIONS[state.skin] ?? COMPANIONS.plain;
  const found = kind.get?.(state);
  els.heroBadge.hidden = !found;
  els.createHero.hidden = Boolean(found);
  els.createHero.textContent = kind.link;
  els.createHero.href = kind.href;
  if (found) {
    const name = document.createElement("span");
    name.className = "hero-name";
    name.textContent = found.name;
    els.heroBadge.replaceChildren(found.art, name);
    els.heroBadge.href = kind.href;
    els.heroBadge.title = kind.title;
    if (found.label) els.heroBadge.setAttribute("aria-label", found.label);
    else els.heroBadge.removeAttribute("aria-label");
  }
}

function renderLevel() {
  const info = xp.levelInfo(logic.totalXp(state));
  els.level.hidden = false;
  renderCompanion();
  els.levelNumber.textContent = info.level;
  els.xpBar.max = info.xpForNext;
  els.xpBar.value = info.xpIntoLevel;
  els.xpText.textContent = `${info.xpIntoLevel} / ${info.xpForNext} XP`;
  els.xpBar.setAttribute("aria-label", `Level ${info.level}: ${info.xpIntoLevel} of ${info.xpForNext} XP to level ${info.level + 1}`);
}

/** "+20 XP" next to the bar after checking a task off; also read out by screen readers. */
function showXpGain(before, after, topThree, reason = null) {
  const gained = after - before;
  if (gained <= 0) return; // unchecking quietly takes XP back
  const levelUp = xp.levelInfo(after).level > xp.levelInfo(before).level;
  const parts = [`+${gained} XP`];
  if (reason) parts.push(reason);
  if (topThree) parts.push("Top 3 done");
  if (levelUp) parts.push(`Level ${xp.levelInfo(after).level}!`);
  els.xpGain.textContent = parts.join(" · ");
  els.xpGain.classList.toggle("level-up", levelUp);
  els.xpGain.classList.remove("show");
  void els.xpGain.offsetWidth; // restart the animation if it's already running
  els.xpGain.classList.add("show");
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
  if (readOnly) return;
  commit(logic.startDay(state, logic.dateKey()));
}

/**
 * Sync holds tasks saved by a newer version of Daily Safar (updated on another computer). This copy
 * can't read them and must not overwrite them: hide the tasks, stop saving, ask for an update.
 */
function enterReadOnly() {
  readOnly = true;
  storage.lock();
  els.taskSection.hidden = true;
  document.getElementById("focus").hidden = true;
  els.updateNotice.hidden = false;
  els.streak.textContent = "";
  renderHeader();
}

async function init() {
  // Independent of the tasks: it reads nothing from the state, and shows even in read-only mode.
  initBookmarks(document.getElementById("bookmarks"));

  storage.onNewerVersion(enterReadOnly);
  const stored = await storage.load();
  if (logic.isNewerVersion(stored)) {
    enterReadOnly();
  } else {
    state = logic.migrate(stored);
    const today = logic.startDay(state, logic.dateKey());
    state = null; // force the first commit to save, so a migrated or new state is persisted
    commit(today); // renders now; the (batched) save finishes in the background. Don't wait for it.
  }

  // Another tab or computer changed the data: pick it up, unless the user is mid-edit here.
  storage.onExternalChange((incoming) => {
    if (readOnly) return;
    if (logic.isNewerVersion(incoming)) return enterReadOnly();
    state = logic.migrate(incoming);
    const editing = document.activeElement?.closest?.(".tasks");
    if (!editing) render();
  });

  // The priority/category menu closes on a click anywhere outside it.
  document.addEventListener("click", (e) => {
    if (openMenuTaskId && !e.target.closest(".task-menu, .task-tags")) closeTagMenu();
  });

  document.addEventListener("visibilitychange", () => {
    if (document.hidden) storage.flush(); // write any batched save before the tab goes away
    else if (!readOnly) {
      checkDay();
      syncTodoist({ minGapMs: 60_000 });
    }
  });
  window.addEventListener("pagehide", () => storage.flush()); // closed or reloaded
  setupCalendarMenu();
  setInterval(checkDay, 60_000);
  syncTodoist();
  setInterval(() => syncTodoist({ minGapMs: 60_000 }), 5 * 60_000);

  // Finished focus sessions (on this computer) earn bonus XP today, each once.
  if (!readOnly) {
    focusTimer = await initFocusTimer(document.getElementById("focus"), {
      tasks: () => (readOnly ? [] : state.day.tasks),
      sessionsToday: () => (readOnly ? 0 : logic.focusCount(state)),
      onDone: (done) => {
        if (readOnly) return;
        const before = logic.totalXp(state);
        const next = logic.creditFocus(state, done);
        if (next === state) return;
        const capped = logic.todayXp(next).focus === logic.todayXp(state).focus;
        commit(next);
        if (capped) return;
        showXpGain(before, logic.totalXp(state), false, "Focus session done");
      },
    });
  }

  // Tasks are already on screen; the calendar fills in on its own and never blocks them.
  initCalendar(document.getElementById("calendar"), {
    isAdded: (eventKey) => !readOnly && logic.hasEventTask(state, eventKey),
    canAdd: () => !readOnly && state.day.tasks.length < logic.MAX_TASKS,
    add: (event) =>
      commit(logic.addTask(state, event.title.slice(0, 120), undefined, { eventId: event.key })),
  });
}

init();

// The projects page (projects.html): projects as bosses. Add projects and steps, check steps off
// (damage), put steps on today's list, and see trophies of defeated bosses.

import * as logic from "./logic.js";
import * as bosses from "./bosses.js";
import { startPage } from "./page-state.js";
import { bossArt } from "./boss-art.js";
import { showSystemMessages } from "./popups.js";
import { themeFor, fill } from "./themes.js";
import * as todoistApi from "./todoist-api.js";
import { createTodoistSync } from "./todoist-sync.js";

const $ = (id) => document.getElementById(id);
let focusKey = null; // after a re-render, focus the element with this data-focus value

const page = startPage({
  render,
  isBusy: () => document.activeElement?.matches?.("input[type='text']"),
  onReadOnly: () => ($("projects-content").hidden = true),
  onCommit: (before, after) => todoist.pushChanges(before, after).catch(showTodoistError),
});

// Todoist: imported projects follow their Todoist tasks; steps checked here are closed there.
const todoist = createTodoistSync({
  getState: () => page.state,
  apply: (next) => {
    if (page.readOnly || next === page.state) return;
    const before = page.state;
    page.commit(next, { fromTodoist: true });
    showSystemMessages(logic.systemMessages(before, page.state));
  },
  onError: showTodoistError,
});

function showTodoistError(e) {
  $("todoist-import-message").textContent = e?.message ?? "Todoist sync failed.";
}

/** Fill the "Import from Todoist" picker, if Todoist is connected. */
async function setupTodoistImport() {
  const token = await todoistApi.getToken();
  if (!token) return;
  $("todoist-import").hidden = false;
  try {
    const list = await todoistApi.projects(token);
    const select = $("todoist-project");
    select.replaceChildren(...list.map((p) => new Option(p.name, p.id)));
    select.dataset.loaded = "true";
    markImported();
  } catch (e) {
    showTodoistError(e);
  }
}

/** Projects already imported can't be picked again. */
function markImported() {
  for (const option of $("todoist-project").options) {
    option.disabled = Boolean(page.state) && logic.hasTodoistProject(page.state, option.value);
  }
}

$("todoist-import").addEventListener("submit", async (e) => {
  e.preventDefault();
  const select = $("todoist-project");
  const option = select.selectedOptions[0];
  if (!option || option.disabled || page.readOnly) return;
  const message = $("todoist-import-message");
  try {
    const token = await todoistApi.getToken();
    const tasks = await todoistApi.projectTasks(token, option.value);
    const next = logic.importTodoistProject(page.state, { id: option.value, name: option.text }, tasks);
    if (next === page.state) {
      message.textContent = page.state.projects.length >= bosses.LIMITS.projects ? "You have the most projects already." : "Couldn't import that project.";
      return;
    }
    const added = next.projects.at(-1);
    message.textContent = `Imported ${added.name} with ${added.steps.length} steps${tasks.length > added.steps.length ? ` (the first ${added.steps.length} of ${tasks.length})` : ""}.`;
    act(next, `add:${added.id}`);
  } catch (err) {
    showTodoistError(err);
  }
});

/** Commit a change, with system messages for damage, defeats and loot (and Hero mode extras). */
function act(next, key = null) {
  const before = page.state;
  const after = logic.settle(next);
  focusKey = key;
  showSystemMessages(logic.systemMessages(before, after));
  page.commit(after);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function categorySelect(project) {
  const select = el("select", "project-category");
  select.setAttribute("aria-label", `Category for ${project.name}`);
  select.append(new Option("No category", ""), ...logic.CATEGORIES.map((c) => new Option(`${c.label} (${c.stat})`, c.id)));
  select.value = project.category ?? "";
  select.dataset.focus = `cat:${project.id}`;
  select.addEventListener("change", () => act(logic.setProjectCategory(page.state, project.id, select.value || null), select.dataset.focus));
  return select;
}

function stepRow(project, step) {
  const li = el("li", "step" + (step.done ? " done" : ""));
  const check = el("input");
  check.type = "checkbox";
  check.checked = step.done;
  check.dataset.focus = `step:${project.id}:${step.id}`;
  check.setAttribute("aria-label", `${step.text} (${bosses.stepDamage(step)} damage)`);
  check.addEventListener("change", () => act(logic.setStepDone(page.state, project.id, step.id, check.checked), check.dataset.focus));

  const text = el("span", "step-text", step.text);

  const damage = el("select", "step-damage");
  damage.setAttribute("aria-label", `How hard is "${step.text}"`);
  damage.disabled = step.done;
  for (const p of logic.PRIORITIES) {
    damage.append(new Option(`${p.id === logic.DEFAULT_PRIORITY ? "Easy" : p.label} · ${bosses.stepDamage({ priority: p.id })} dmg`, p.id));
  }
  damage.value = String(step.priority);
  damage.dataset.focus = `dmg:${project.id}:${step.id}`;
  damage.addEventListener("change", () =>
    act(logic.setStepPriority(page.state, project.id, step.id, Number(damage.value)), damage.dataset.focus)
  );

  const onToday = logic.hasStepTask(page.state, project.id, step.id);
  const today = el("button", "step-today", onToday ? "On today" : "+ Today");
  today.type = "button";
  today.disabled = step.done || onToday || page.state.day.tasks.length >= logic.MAX_TASKS;
  today.setAttribute("aria-label", onToday ? `"${step.text}" is on today's list` : `Add "${step.text}" to today's list`);
  today.addEventListener("click", () => act(logic.addStepToToday(page.state, project.id, step.id), `step:${project.id}:${step.id}`));

  const remove = el("button", "remove", "×");
  remove.type = "button";
  remove.setAttribute("aria-label", `Remove step "${step.text}"`);
  remove.addEventListener("click", () => act(logic.removeStep(page.state, project.id, step.id), `add:${project.id}`));

  li.append(check, text, damage, today, remove);
  return li;
}

function bossCard(project, theme) {
  const today = page.state.day.date;
  const hp = bosses.bossHp(project);
  const raging = bosses.isRaging(project, today);
  const type = bosses.bossType(project.bossType);
  const done = project.steps.filter((st) => st.done).length;

  const li = el("li", "boss" + (raging ? " raging" : ""));
  li.dataset.id = project.id;
  const head = el("div", "boss-head");
  const titleBox = el("div", "boss-title");
  const name = el("h3", "boss-name", project.name);
  titleBox.append(name);
  if (theme.kindLabel) titleBox.append(el("p", "boss-kind", type.name));

  const giveUp = el("button", "give-up", "Delete");
  giveUp.type = "button";
  giveUp.setAttribute("aria-label", `Delete project "${project.name}"`);
  giveUp.addEventListener("click", () => {
    if (confirm(`Delete "${project.name}" and its ${project.steps.length} steps? This can't be undone.`)) {
      act(logic.removeProject(page.state, project.id), "new-project");
    }
  });
  head.append(...(theme.art ? [bossArt(project.bossType, { size: 64, raging })] : []), titleBox, categorySelect(project), giveUp);

  const hpRow = el("div", "hp-row");
  const bar = el("progress", "hp-bar");
  bar.max = Math.max(hp.max, 1);
  if (theme.meter === "hp") {
    bar.value = hp.current;
    bar.setAttribute("aria-label", `${project.name}: ${hp.current} of ${hp.max} HP left`);
    hpRow.append(el("span", "hp-label", "HP"), bar, el("span", "hp-text", `${hp.current} / ${hp.max}`));
  } else {
    bar.value = hp.max - hp.current;
    bar.setAttribute("aria-label", `${project.name}: ${done} of ${project.steps.length} steps done`);
    hpRow.append(bar, el("span", "hp-text", `${done} of ${project.steps.length} steps`));
  }

  const parts = [head, hpRow];
  if (raging) {
    const days = bosses.daysBetween(project.touchedOn, today);
    parts.push(el("p", "rage-note", fill(theme.stale, { days })));
  }
  if (!project.steps.length) parts.push(el("p", "sheet-note", theme.meter === "hp" ? "Add steps to give this boss its HP." : "Add the steps it takes to finish."));

  const steps = el("ul", "steps");
  steps.append(...project.steps.map((st) => stepRow(project, st)));
  parts.push(steps);

  const form = el("form", "add-step");
  const input = el("input");
  input.type = "text";
  input.maxLength = bosses.LIMITS.stepLength;
  input.placeholder = project.steps.length >= bosses.LIMITS.steps ? "This boss has the most steps it can have" : "Add a step (p1–p3 for harder steps)";
  input.disabled = project.steps.length >= bosses.LIMITS.steps;
  input.setAttribute("aria-label", `New step for ${project.name}`);
  input.dataset.focus = `add:${project.id}`;
  form.append(input);
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    if (!input.value.trim()) return;
    act(logic.addStep(page.state, project.id, input.value), input.dataset.focus);
  });
  parts.push(form);

  li.append(...parts);
  return li;
}

function trophyRow(t) {
  const li = el("li", "trophy");
  const info = el("div");
  const when = new Date(`${t.defeatedOn}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  const detail = themeFor(page.state).kindLabel ? `${bosses.bossType(t.bossType).name} · ${t.hp} HP · ${when}` : `Finished ${when}`;
  info.append(el("strong", null, t.name), el("span", null, detail));
  const art = themeFor(page.state).art;
  li.append(...(art ? [bossArt(t.bossType, { size: 40 })] : []), info);
  return li;
}

function render() {
  if (page.readOnly) return;
  const { projects, trophies } = page.state;
  const theme = themeFor(page.state);
  document.title = `${theme.pageTitle} · Daily Safar`;
  $("page-heading").textContent = theme.pageTitle;
  $("page-intro").textContent = theme.intro;
  $("add-project").textContent = theme.addButton;
  $("project-name").placeholder = theme.addPlaceholder;
  $("trophies-title").textContent = theme.completed;
  $("no-trophies").textContent = theme.completedEmpty;
  $("no-projects").textContent = theme.noneYet;
  document.body.classList.toggle("as-progress", theme.meter === "progress");
  const full = projects.length >= bosses.LIMITS.projects;
  $("project-name").disabled = full;
  $("new-project").querySelector("button").disabled = full;
  $("todoist-import").querySelector("button").disabled = full;
  if ($("todoist-project").dataset.loaded) markImported();
  $("project-limit").hidden = !full;
  $("project-limit").textContent = `You can have ${bosses.LIMITS.projects} going at once. Finish or delete one to start another.`;

  $("no-projects").hidden = projects.length > 0;
  $("bosses").replaceChildren(...projects.map((p) => bossCard(p, theme)));

  $("trophy-count").textContent = trophies.length ? String(page.state.game.bossesDefeated) : "";
  $("no-trophies").hidden = trophies.length > 0;
  $("trophies").replaceChildren(...[...trophies].reverse().map(trophyRow));

  if (focusKey) {
    const target = focusKey === "new-project" ? $("project-name") : document.querySelector(`[data-focus="${CSS.escape(focusKey)}"]`);
    focusKey = null;
    target?.focus();
  }
}

$("new-project").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("project-name");
  if (!input.value.trim() || page.readOnly) return;
  const next = logic.addProject(page.state, input.value);
  if (next === page.state) return;
  input.value = "";
  const added = next.projects.at(-1);
  act(next, `add:${added.id}`);
});

setupTodoistImport();
page.ready?.then?.(() => todoist.sync());

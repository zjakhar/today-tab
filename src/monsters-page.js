// Monster mode page (monsters.html): choose a starter, then manage the team and watch eggs hatch.

import * as logic from "./logic.js";
import * as monsters from "./monsters.js";
import { startPage } from "./page-state.js";
import { creatureArt, monsterArt, eggArt } from "./creature-art.js";

const $ = (id) => document.getElementById(id);
let focusKey = null;

const page = startPage({
  render,
  isBusy: () => document.activeElement?.matches?.("input[type='text']"),
  onReadOnly: () => {
    $("starter").hidden = true;
    $("team-view").hidden = true;
  },
});

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function renderStarters() {
  $("starter-options").replaceChildren(...monsters.STARTERS.map((line) => {
    const button = el("button", "class-card starter");
    button.type = "button";
    button.append(
      creatureArt({ shape: line.shape, color: line.color, size: 110, scale: 0.7, mood: "happy" }),
      el("strong", null, line.names[0]),
      el("span", "class-blurb", `Evolves into ${line.names[1]}, then ${line.names[2]}`),
    );
    button.addEventListener("click", () => {
      let next = logic.startMonsters(page.state, line.id);
      next = logic.setSkin(next, "monster"); // choosing a starter switches to Monster mode
      focusKey = "team";
      page.commit(next);
    });
    return button;
  }));
}

function creatureCard(c, m) {
  const active = m.active === c.id;
  const li = el("li", "creature" + (active ? " active" : ""));
  const stage = monsters.stageOf(c);
  const nextAt = [1, 3][stage];
  const line = monsters.lineInfo(c.line);
  li.append(monsterArt(c, 110), el("h3", "creature-name", monsters.displayName(c)));
  const sub = c.nickname ? `${monsters.speciesName(c)} · ` : "";
  li.append(el("p", "creature-sub", `${sub}Stage ${stage + 1} · ${c.bosses} ${c.bosses === 1 ? "boss" : "bosses"} beaten`));
  li.append(el("p", "creature-sub", nextAt === undefined ? "Fully evolved" : `Evolves into ${line.names[stage + 1]} after ${nextAt - c.bosses} more`));

  const nick = el("input", "creature-nick");
  nick.type = "text";
  nick.maxLength = monsters.NAME_MAX;
  nick.value = c.nickname;
  nick.placeholder = "Nickname";
  nick.setAttribute("aria-label", `Nickname for ${monsters.displayName(c)}`);
  const save = () => page.commit(logic.renameCreature(page.state, c.id, nick.value));
  nick.addEventListener("blur", save);
  nick.addEventListener("keydown", (e) => e.key === "Enter" && nick.blur());
  li.append(nick);

  if (active) li.append(el("span", "active-badge", "Active"));
  else {
    const b = el("button", null, "Make active");
    b.type = "button";
    b.setAttribute("aria-label", `Make ${monsters.displayName(c)} active`);
    b.addEventListener("click", () => {
      focusKey = "team";
      page.commit(logic.setActiveCreature(page.state, c.id));
    });
    li.append(b);
  }
  return li;
}

function eggCard(e) {
  const li = el("li", "creature egg");
  const done = Math.min(monsters.EGG_TASKS, logic.tasksDone(page.state) - e.since);
  li.append(eggArt(e, 90), el("h3", "creature-name", "Mystery egg"));
  li.append(el("p", "creature-sub", `Hatches in ${monsters.EGG_TASKS - done} more ${monsters.EGG_TASKS - done === 1 ? "task" : "tasks"}`));
  const bar = el("progress", "xp-bar");
  bar.max = monsters.EGG_TASKS;
  bar.value = done;
  bar.setAttribute("aria-label", `Egg: ${done} of ${monsters.EGG_TASKS} tasks`);
  li.append(bar);
  return li;
}

function render() {
  if (page.readOnly) return;
  const m = page.state.monsters;
  $("starter").hidden = Boolean(m);
  $("team-view").hidden = !m;
  if (!m) return renderStarters();
  $("team").replaceChildren(...m.team.map((c) => creatureCard(c, m)));
  $("no-eggs").hidden = m.eggs.length > 0;
  $("eggs").replaceChildren(...m.eggs.map(eggCard));
  if (focusKey === "team") {
    focusKey = null;
    $("team-heading").setAttribute("tabindex", "-1");
    $("team-heading").focus();
  }
}

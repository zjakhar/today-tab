// The character sheet page (hero.html): create or edit the hero, and see level, stats and titles.
// Same data as the new tab page, through the same logic.js and storage.js.

import * as logic from "./logic.js";
import * as xp from "./xp.js";
import * as bosses from "./bosses.js";
import { startPage } from "./page-state.js";
import * as hero from "./hero.js";
import { portrait } from "./portrait.js";

const $ = (id) => document.getElementById(id);
const HAIR_NAMES = { short: "Short", long: "Long", curly: "Curly", bun: "Bun", buzz: "Buzz cut", none: "None" };
const HAIR_COLOR_NAMES = ["Black", "Dark brown", "Copper", "Blonde", "Silver", "Red"];

let editing = false;
let draft = null; // the form's current choices: { name, classId, look }


// ---- Form ----

function defaultDraft() {
  return { name: "", classId: hero.CLASSES[0].id, look: { skin: hero.LOOK.skin[1], hair: "short", hairColor: hero.LOOK.hairColor[1] } };
}

/** A group of radio inputs. `options`: [{ value, label, content? }]. */
function radioGroup(container, name, options, selected, onPick) {
  container.replaceChildren(
    ...options.map((o) => {
      const label = document.createElement("label");
      label.className = "option";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = name;
      input.value = o.value;
      input.checked = o.value === selected;
      input.addEventListener("change", () => onPick(o.value));
      label.append(input, o.content ?? document.createTextNode(o.label));
      if (o.content) label.setAttribute("aria-label", o.label);
      return label;
    })
  );
}

function swatch(color) {
  const span = document.createElement("span");
  span.className = "swatch";
  span.style.background = color;
  return span;
}

function classCard(c) {
  const box = document.createElement("span");
  box.className = "class-card";
  const name = document.createElement("strong");
  name.textContent = c.name;
  const stat = document.createElement("span");
  stat.className = "class-stat";
  stat.textContent = `${c.stat} +2`;
  stat.style.color = c.color;
  const blurb = document.createElement("span");
  blurb.className = "class-blurb";
  blurb.textContent = c.blurb;
  box.append(name, stat, blurb);
  return box;
}

function renderForm() {
  $("form-heading").textContent = page.state.hero ? "Edit your hero" : "Create your hero";
  $("save-hero").textContent = page.state.hero ? "Save changes" : "Create hero";
  $("cancel-edit").hidden = !page.state.hero;
  $("hero-name").value = draft.name;

  const pick = (fn) => (value) => {
    fn(value);
    renderPreview();
  };
  radioGroup($("class-options"), "class",
    hero.CLASSES.map((c) => ({ value: c.id, label: `${c.name}: ${c.stat} +2. ${c.blurb}`, content: classCard(c) })),
    draft.classId, pick((v) => (draft.classId = v)));
  radioGroup($("skin-options"), "skin",
    hero.LOOK.skin.map((c, i) => ({ value: c, label: `Skin tone ${i + 1}`, content: swatch(c) })),
    draft.look.skin, pick((v) => (draft.look.skin = v)));
  radioGroup($("hair-options"), "hair",
    hero.LOOK.hair.map((h) => ({ value: h, label: HAIR_NAMES[h] ?? h })),
    draft.look.hair, pick((v) => (draft.look.hair = v)));
  radioGroup($("hair-color-options"), "hairColor",
    hero.LOOK.hairColor.map((c, i) => ({ value: c, label: HAIR_COLOR_NAMES[i] ?? `Hair color ${i + 1}`, content: swatch(c) })),
    draft.look.hairColor, pick((v) => (draft.look.hairColor = v)));
  renderPreview();
}

function renderPreview() {
  $("preview").replaceChildren(portrait({ classId: draft.classId, look: draft.look }, 160));
  const c = hero.classInfo(draft.classId);
  $("preview-class").textContent = `${draft.name.trim() || "Your hero"} · ${c.name}`;
}

function setupForm() {
  $("hero-name").addEventListener("input", (e) => {
    draft.name = e.target.value;
    $("name-error").hidden = true;
    renderPreview();
  });
  $("hero-form").addEventListener("submit", (e) => {
    e.preventDefault();
    if (!draft.name.trim()) {
      $("name-error").hidden = false;
      $("hero-name").setAttribute("aria-invalid", "true");
      $("hero-name").focus();
      return;
    }
    $("hero-name").removeAttribute("aria-invalid");
    editing = false;
    commit(logic.saveHero(page.state, draft));
    $("edit-hero").focus();
  });
  $("cancel-edit").addEventListener("click", () => {
    editing = false;
    render();
    $("edit-hero").focus();
  });
  $("edit-hero").addEventListener("click", () => {
    editing = true;
    draft = structuredClone({ name: page.state.hero.name, classId: page.state.hero.classId, look: page.state.hero.look });
    render();
    $("hero-name").focus();
  });
  $("active-title").addEventListener("change", (e) => {
    commit(logic.setActiveTitle(page.state, e.target.value || null));
  });
}

// ---- Sheet ----

function statRow(stat, value, categoryXp) {
  const li = document.createElement("li");
  li.className = "stat";
  const id = document.createElement("span");
  id.className = "stat-id";
  id.textContent = stat.id;
  const name = document.createElement("span");
  name.className = "stat-name";
  name.textContent = `${stat.name} · ${logic.categoryInfo(stat.category).label}`;
  const val = document.createElement("span");
  val.className = "stat-value";
  val.textContent = value;

  // Progress toward the next point, from this category's XP.
  const base = hero.statFromXp(categoryXp);
  const from = hero.xpForStat(base);
  const to = hero.xpForStat(base + 1);
  const bar = document.createElement("progress");
  bar.className = "xp-bar stat-bar";
  bar.max = to - from;
  bar.value = categoryXp - from;
  bar.setAttribute("aria-label", `${stat.name}: ${categoryXp - from} of ${to - from} XP to the next point`);

  li.append(id, name, val, bar);
  return li;
}

function renderSheet() {
  const h = page.state.hero;
  const p = logic.heroProgress(page.state);
  const info = xp.levelInfo(p.xp);
  const c = hero.classInfo(h.classId);
  const catXp = logic.categoryXp(page.state);

  $("sheet-portrait").replaceChildren(portrait(h, 120));
  $("hero-heading").textContent = h.name;
  const title = h.activeTitle ? ` · ${hero.titleInfo(h.activeTitle).name}` : "";
  $("hero-subtitle").textContent = `Level ${info.level} ${c.name}${title}`;

  const select = $("active-title");
  const none = new Option("None", "");
  select.replaceChildren(none, ...h.titles.map((id) => new Option(hero.titleInfo(id).name, id)));
  select.value = h.activeTitle ?? "";
  select.disabled = h.titles.length === 0;

  $("sheet-level").textContent = `Level ${info.level}`;
  $("sheet-xp-bar").max = info.xpForNext;
  $("sheet-xp-bar").value = info.xpIntoLevel;
  $("sheet-xp-bar").setAttribute("aria-label", `${info.xpIntoLevel} of ${info.xpForNext} XP to level ${info.level + 1}`);
  $("sheet-xp").textContent = `${info.xpIntoLevel} / ${info.xpForNext} XP · ${p.xp} total`;

  $("stats").replaceChildren(...hero.STATS.map((s) => statRow(s, p.stats[s.id], catXp[s.category] ?? 0)));

  const record = [
    ["Tasks finished", p.tasksDone],
    ["Current streak", `${p.streak} ${p.streak === 1 ? "day" : "days"}`],
    ["Top 3 days", page.state.completedDays.length],
    ["Total XP", p.xp],
  ];
  $("record").replaceChildren(
    ...record.flatMap(([k, v]) => {
      const dt = document.createElement("dt");
      dt.textContent = k;
      const dd = document.createElement("dd");
      dd.textContent = v;
      return [dt, dd];
    })
  );

  renderLoot();

  $("titles-count").textContent = `${h.titles.length} of ${hero.TITLES.length}`;
  $("titles").replaceChildren(
    ...hero.TITLES.map((t) => {
      const earned = h.titles.includes(t.id);
      const li = document.createElement("li");
      li.className = "title" + (earned ? " earned" : " locked");
      const name = document.createElement("strong");
      name.textContent = earned ? t.name : `🔒 ${t.name}`;
      const desc = document.createElement("span");
      desc.textContent = t.description;
      li.append(name, desc);
      if (!earned) li.setAttribute("aria-label", `${t.name}, locked: ${t.description}`);
      return li;
    })
  );
}

const SLOT_NAMES = { head: "Head", face: "Face", neck: "Neck" };

function renderLoot() {
  const owned = page.state.game.loot;
  const equipped = page.state.hero.equipped;
  $("loot-count").textContent = `${owned.length} of ${bosses.LOOT.length}`;
  $("loot-empty").hidden = owned.length > 0;
  $("loot").replaceChildren(
    ...owned.map((id) => {
      const item = bosses.lootInfo(id);
      const worn = equipped[item.slot] === id;
      const li = document.createElement("li");
      li.className = "loot-item" + (worn ? " worn" : "");
      const name = document.createElement("strong");
      name.textContent = item.name;
      const slot = document.createElement("span");
      slot.textContent = SLOT_NAMES[item.slot];
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = worn ? "Take off" : "Wear";
      button.setAttribute("aria-label", `${worn ? "Take off" : "Wear"} ${item.name}`);
      button.addEventListener("click", () => {
        commit(logic.equipItem(page.state, item.slot, worn ? null : id));
        document.querySelector(`.loot-item button[aria-label$="${CSS.escape(item.name)}"]`)?.focus();
      });
      li.append(name, slot, button);
      return li;
    })
  );
}

function render() {
  if (page.readOnly) return;
  const showForm = !page.state.hero || editing;
  $("hero-form").hidden = !showForm;
  $("sheet").hidden = showForm;
  if (showForm) {
    draft ??= defaultDraft();
    renderForm();
  } else {
    draft = null;
    renderSheet();
  }
}

const page = startPage({
  render,
  isBusy: () => editing || Boolean(document.activeElement?.closest?.("form")),
  onReadOnly: () => {
    $("hero-form").hidden = true;
    $("sheet").hidden = true;
  },
});
const commit = (next) => page.commit(next);
page.ready.then(() => !page.readOnly && setupForm());

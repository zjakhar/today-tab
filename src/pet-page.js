// Pet mode page (pet.html): adopt or edit the pet, and see its stage and mood.

import * as logic from "./logic.js";
import * as pet from "./pet.js";
import { startPage } from "./page-state.js";
import { petArt } from "./creature-art.js";

const $ = (id) => document.getElementById(id);
const COLOR_NAMES = ["Green", "Coral", "Blue", "Sand", "Lilac", "Grey"];
let editing = false;
let draft = null;

const page = startPage({
  render,
  isBusy: () => editing || Boolean(document.activeElement?.closest?.("form")),
  onReadOnly: () => {
    $("pet-form").hidden = true;
    $("pet-view").hidden = true;
  },
});

function radios(container, name, options, selected, onPick) {
  container.replaceChildren(...options.map((o) => {
    const label = document.createElement("label");
    label.className = "option";
    const input = document.createElement("input");
    input.type = "radio";
    input.name = name;
    input.value = o.value;
    input.checked = o.value === selected;
    input.addEventListener("change", () => onPick(o.value));
    label.append(input, o.content);
    label.setAttribute("aria-label", o.label);
    return label;
  }));
}

function renderForm() {
  $("pet-form-heading").textContent = page.state.pet ? "Edit your pet" : "Adopt a pet";
  $("save-pet").textContent = page.state.pet ? "Save changes" : "Adopt";
  $("cancel-pet").hidden = !page.state.pet;
  $("pet-name").value = draft.name;
  const pick = (fn) => (v) => { fn(v); renderPreview(); };
  radios($("species-options"), "species", pet.SPECIES.map((s) => {
    const card = document.createElement("span");
    card.className = "class-card";
    const n = document.createElement("strong");
    n.textContent = s.name;
    const b = document.createElement("span");
    b.className = "class-blurb";
    b.textContent = s.blurb;
    card.append(n, b);
    return { value: s.id, label: `${s.name}: ${s.blurb}`, content: card };
  }), draft.species, pick((v) => (draft.species = v)));
  radios($("color-options"), "color", pet.COLORS.map((c, i) => {
    const sw = document.createElement("span");
    sw.className = "swatch";
    sw.style.background = c;
    return { value: c, label: COLOR_NAMES[i] ?? `Color ${i + 1}`, content: sw };
  }), draft.color, pick((v) => (draft.color = v)));
  renderPreview();
}

function renderPreview() {
  // Show the grown-up look in the preview, so the choice of kind is visible.
  const status = { stage: pet.STAGES.at(-2), mood: "happy" };
  $("pet-preview").replaceChildren(petArt(draft, status, 180));
}

function renderView() {
  const p = page.state.pet;
  const status = logic.petStatus(page.state);
  const species = pet.speciesInfo(p.species);
  const mood = pet.moodInfo(status.mood);
  $("pet-art").replaceChildren(petArt(p, status, 180));
  $("pet-heading").textContent = p.name;
  $("pet-sub").textContent = status.stage.id === "egg"
    ? `${species.name} egg · hatches at level 2`
    : `${status.stage.name} ${species.name} · Level ${status.level}`;
  const strong = document.createElement("strong");
  strong.textContent = mood.name;
  $("pet-mood").replaceChildren(strong, document.createTextNode(` · ${p.name} ${mood.text}`));

  const i = pet.STAGES.indexOf(status.stage);
  const next = pet.STAGES[i + 1];
  if (next) {
    const span = next.minLevel - status.stage.minLevel;
    $("grow-bar").max = span;
    $("grow-bar").value = status.level - status.stage.minLevel;
    $("grow-label").textContent = `Grows into ${next.name} at level ${next.minLevel}`;
    $("grow-bar").setAttribute("aria-label", `Level ${status.level}; becomes ${next.name} at level ${next.minLevel}`);
    $("grow-bar").hidden = false;
  } else {
    $("grow-label").textContent = "Fully grown.";
    $("grow-bar").hidden = true;
  }
}

function render() {
  if (page.readOnly) return;
  const showForm = !page.state.pet || editing;
  $("pet-form").hidden = !showForm;
  $("pet-view").hidden = showForm;
  if (showForm) {
    draft ??= page.state.pet ? { ...page.state.pet } : { name: "", species: pet.SPECIES[0].id, color: pet.COLORS[0] };
    renderForm();
  } else {
    draft = null;
    renderView();
  }
}

$("pet-name").addEventListener("input", (e) => {
  draft.name = e.target.value;
  $("pet-name-error").hidden = true;
});
$("pet-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (!draft.name.trim()) {
    $("pet-name-error").hidden = false;
    $("pet-name").focus();
    return;
  }
  const adopting = !page.state.pet;
  editing = false;
  let next = logic.savePet(page.state, draft);
  if (adopting) next = logic.setSkin(next, "pet"); // adopting a pet switches to Pet mode
  page.commit(next);
  $("edit-pet").focus();
});
$("cancel-pet").addEventListener("click", () => {
  editing = false;
  render();
  $("edit-pet").focus();
});
$("edit-pet").addEventListener("click", () => {
  editing = true;
  draft = { ...page.state.pet };
  render();
  $("pet-name").focus();
});

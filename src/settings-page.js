// Settings (settings.html): choose the skin. Switching never loses progress.

import * as logic from "./logic.js";
import { startPage } from "./page-state.js";

const $ = (id) => document.getElementById(id);

const SKINS = [
  { id: "plain", name: "Plain", blurb: "Just your tasks, XP and level. No characters." },
  { id: "hero", name: "Hero", blurb: "A LitRPG character with a class, stats, titles and loot.", page: "hero.html", has: (s) => s.hero, make: "Create your hero" },
  { id: "pet", name: "Pet", blurb: "A companion that grows as you level up. Its mood follows your streak.", page: "pet.html", has: (s) => s.pet, make: "Adopt your pet" },
  { id: "monster", name: "Monster", blurb: "Raise a team of original creatures. They evolve as you beat bosses.", page: "monsters.html", has: (s) => s.monsters, make: "Choose your first creature" },
];

const page = startPage({ render, onReadOnly: () => ($("settings-content").hidden = true) });

function render() {
  const current = page.state.skin;
  $("skin-options").replaceChildren(
    ...SKINS.map((skin) => {
      const label = document.createElement("label");
      label.className = "option skin-option";
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "skin";
      input.value = skin.id;
      input.checked = skin.id === current;
      input.addEventListener("change", () => {
        page.commit(logic.setSkin(page.state, skin.id));
        $("skin-options").querySelector(`input[value="${skin.id}"]`)?.focus();
      });
      const card = document.createElement("span");
      card.className = "class-card";
      const name = document.createElement("strong");
      name.textContent = skin.name;
      const blurb = document.createElement("span");
      blurb.className = "class-blurb";
      blurb.textContent = skin.blurb;
      card.append(name, blurb);
      label.append(input, card);
      return label;
    })
  );

  // If the chosen mode has no companion yet, point the way.
  const skin = SKINS.find((s) => s.id === current);
  const next = $("skin-next");
  next.replaceChildren();
  next.hidden = !skin.page;
  if (skin.page) {
    const link = document.createElement("a");
    link.href = skin.page;
    link.className = "skin-link";
    link.textContent = skin.has(page.state) ? `Open ${skin.name.toLowerCase()} page →` : `${skin.make} →`;
    next.append(link);
  }
}

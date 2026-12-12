import { test } from "node:test";
import assert from "node:assert/strict";
import * as T from "../src/themes.js";
import * as L from "../src/logic.js";

const DAY = "2026-12-12";

test("every theme has the same keys", () => {
  const keys = Object.keys(T.THEMES.plain).sort();
  for (const [skin, theme] of Object.entries(T.THEMES)) assert.deepEqual(Object.keys(theme).sort(), keys, skin);
  assert.deepEqual(Object.keys(T.THEMES).sort(), [...L.SKINS].sort());
});

test("fill replaces known placeholders only", () => {
  assert.equal(T.fill("{a} and {b}", { a: 1 }), "1 and {b}");
});

test("plain mode calls them projects; hero, bosses; pet uses the pet's name", () => {
  let s = L.createState(DAY);
  assert.equal(T.themeFor(s).section, "Projects");
  assert.equal(T.themeFor(s).art, false);
  assert.equal(T.themeFor(L.setSkin(s, "hero")).section, "Boss fights");
  s = L.setSkin(L.savePet(s, { name: "Mochi", species: "mossling", color: "#7fb069" }), "pet");
  assert.equal(T.themeFor(s).section, "Mochi's adventures");
  assert.equal(T.themeFor(L.setSkin(L.createState(DAY), "pet")).section, "Your pet's adventures");
  assert.equal(T.themeFor(L.setSkin(s, "monster")).section, "Battles");
});

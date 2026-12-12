import { test } from "node:test";
import assert from "node:assert/strict";
import * as H from "../src/hero.js";
import * as L from "../src/logic.js";

const DAY = "2026-12-12";
const look = { skin: H.LOOK.skin[2], hair: "curly", hairColor: H.LOOK.hairColor[1] };
const fields = { name: "Ash", classId: "scholar", look };

test("hero.json is consistent: stats match categories, classes and titles are valid", () => {
  const categoryIds = new Set(L.CATEGORIES.map((c) => c.id));
  assert.deepEqual(H.STATS.map((s) => s.id), ["STR", "INT", "CHA", "WIS", "VIT"]);
  for (const s of H.STATS) {
    assert.ok(categoryIds.has(s.category), s.id);
    assert.equal(L.categoryInfo(s.category).stat, s.id, `${s.category} raises ${s.id}`);
  }
  for (const c of H.CLASSES) assert.ok(H.STATS.some((s) => s.id === c.stat), c.id);
  const ids = H.TITLES.map((t) => t.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const t of H.TITLES) {
    const w = t.when;
    const ok = [w.tasks, w.level, w.streak, w.bosses].some(Number.isInteger) || (H.STATS.some((s) => s.id === w.stat) && Number.isInteger(w.min));
    assert.ok(ok, `${t.id} has a condition`);
  }
});

test("stats grow quickly at first, then slower: 1 + √(xp ÷ 10)", () => {
  assert.deepEqual([0, 9, 10, 39, 40, 90, 1000].map(H.statFromXp), [1, 1, 2, 2, 3, 4, 11]);
  for (let p = 1; p < 30; p++) assert.equal(H.statFromXp(H.xpForStat(p)), p);
});

test("the class's stat starts 2 higher; everything else starts at 1", () => {
  assert.deepEqual(H.statsFor({}, "warrior"), { STR: 3, INT: 1, CHA: 1, WIS: 1, VIT: 1 });
  assert.deepEqual(H.statsFor({ learning: 40, fitness: 10 }, "scholar"), { STR: 2, INT: 5, CHA: 1, WIS: 1, VIT: 1 });
  assert.deepEqual(H.statsFor({}, undefined), { STR: 1, INT: 1, CHA: 1, WIS: 1, VIT: 1 });
});

test("createHero validates name, class and look", () => {
  assert.deepEqual(H.createHero({ ...fields, name: "  Ash  " }), { name: "Ash", classId: "scholar", look, titles: [], activeTitle: null, equipped: {} });
  assert.equal(H.createHero({ ...fields, name: "   " }), null);
  assert.equal(H.createHero({ ...fields, name: "x".repeat(H.NAME_MAX + 1) }), null);
  assert.equal(H.createHero({ ...fields, classId: "pirate" }), null);
  assert.equal(H.createHero({ ...fields, look: { ...look, hair: "mohawk" } }), null);
  assert.equal(H.createHero({ ...fields, look: { ...look, skin: "red" } }), null);
  assert.equal(H.createHero({ ...fields, look: { skin: look.skin, hair: look.hair } }), null);
});

test("progressEvents lists gains as LitRPG messages, and stays quiet about losses", () => {
  const before = { xp: 90, level: 1, stats: { STR: 1, INT: 3, CHA: 1, WIS: 1, VIT: 1 }, titles: [] };
  const after = { xp: 120, level: 2, stats: { STR: 1, INT: 5, CHA: 1, WIS: 1, VIT: 1 }, titles: ["first-step"] };
  assert.deepEqual(H.progressEvents(before, after).map((e) => e.text), [
    "+30 XP", "Level Up! You are now Level 2", "INT +2", "Title unlocked: First Step",
  ]);
  assert.deepEqual(H.progressEvents(after, { ...before, titles: ["first-step"] }), []);
});

// ---- logic.js: the hero in the task state ----

function withDone(state, n, { priority = 4, category = null } = {}) {
  for (let i = 0; i < n; i++) {
    const id = `d${state.day.tasks.length}`;
    state = L.addTask(state, "Task", id);
    state = L.setPriority(state, id, priority);
    state = L.setCategory(state, id, category);
    state = L.toggleTask(state, id);
  }
  return state;
}

test("saveHero creates a hero and unlocks titles already earned", () => {
  let s = L.createState(DAY);
  s = { ...s, game: { ...s.game, xp: 2000, tasksDone: 120 } };
  s = L.saveHero(s, fields);
  assert.equal(s.hero.name, "Ash");
  assert.deepEqual(s.hero.titles, ["first-step", "centurion", "adventurer"]); // level 6, 120 tasks
  assert.equal(L.isValidState(s), true);
  assert.equal(L.saveHero(s, { ...fields, classId: "nope" }), s);
});

test("editing the hero keeps earned titles and the chosen title", () => {
  let s = L.saveHero(withDone(L.createState(DAY), 1), fields);
  s = L.setActiveTitle(s, "first-step");
  s = L.saveHero(s, { ...fields, name: "Ashley", classId: "bard" });
  assert.equal(s.hero.name, "Ashley");
  assert.deepEqual(s.hero.titles, ["first-step"]);
  assert.equal(s.hero.activeTitle, "first-step");
});

test("titles unlock as you play and stay unlocked after unchecking", () => {
  let s = L.saveHero(L.createState(DAY), fields);
  assert.deepEqual(s.hero.titles, []);
  s = L.unlockTitles(withDone(s, 1));
  assert.deepEqual(s.hero.titles, ["first-step"]);
  s = L.unlockTitles(L.toggleTask(s, "d0"));
  assert.deepEqual(s.hero.titles, ["first-step"]);
  assert.equal(L.unlockTitles(s), s); // nothing new: same object
});

test("stat titles: INT 10 from learning tasks", () => {
  let s = L.saveHero(L.createState(DAY), { ...fields, classId: "warrior" });
  s = { ...s, game: { ...s.game, byCategory: { learning: 800 } } }; // INT 1 + √80 = 9
  assert.equal(L.heroProgress(s).stats.INT, 9);
  s = L.unlockTitles(withDone(s, 1, { priority: 1, category: "learning" })); // 830 → 10
  assert.equal(L.heroProgress(s).stats.INT, 10);
  assert.ok(s.hero.titles.includes("bookworm"));
});

test("tasks finished are counted, and banked at midnight", () => {
  let s = withDone(L.createState("2026-12-11"), 2);
  assert.equal(L.tasksDone(s), 2);
  s = L.startDay(s, DAY);
  assert.equal(s.game.tasksDone, 2);
  assert.equal(L.tasksDone(withDone(s, 1)), 3);
});

test("setActiveTitle only accepts earned titles", () => {
  let s = L.saveHero(withDone(L.createState(DAY), 1), fields);
  assert.equal(L.setActiveTitle(s, "champion"), s);
  s = L.setActiveTitle(s, "first-step");
  assert.equal(s.hero.activeTitle, "first-step");
  assert.equal(L.setActiveTitle(s, null).hero.activeTitle, null);
  assert.equal(L.setActiveTitle(L.createState(DAY), "first-step").hero, null);
});

test("isValidState rejects a bad hero", () => {
  const good = L.saveHero(L.createState(DAY), fields);
  const bad = (h) => L.isValidState({ ...good, hero: { ...good.hero, ...h } });
  assert.equal(L.isValidState(good), true);
  assert.equal(bad({ name: "" }), false);
  assert.equal(bad({ classId: "pirate" }), false);
  assert.equal(bad({ titles: ["made-up"] }), false);
  assert.equal(bad({ titles: ["first-step", "first-step"] }), false);
  assert.equal(bad({ activeTitle: "first-step" }), false); // not earned
  assert.equal(bad({ look: null }), false);
  assert.equal(L.isValidState({ ...good, hero: undefined }), false);
});

test("v3 data migrates: tasks counted from zero, no hero", () => {
  const v3 = { version: 3, day: { date: DAY, tasks: [] }, completedDays: [], game: { xp: 300, byCategory: { social: 30 }, bankedDate: "2026-12-11" } };
  const v4 = L.migrate(v3, DAY);
  assert.equal(v4.version, L.STATE_VERSION);
  assert.deepEqual(v4.game, { xp: 300, byCategory: { social: 30 }, tasksDone: 0, bossesDefeated: 0, loot: [], bankedDate: "2026-12-11" });
  assert.equal(v4.hero, null);
});

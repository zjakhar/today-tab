import { test } from "node:test";
import assert from "node:assert/strict";
import * as X from "../src/xp.js";
import * as L from "../src/logic.js";

const DAY = "2026-12-12";
const task = (priority, category = null, done = true) => ({ id: String(Math.random()), text: "t", done, priority, category });

// ---- xp.js: the rules ----

test("task XP comes from priority: P1 30, P2 20, P3 10, none 5", () => {
  assert.deepEqual([1, 2, 3, 4].map((p) => X.taskXp({ priority: p })), [30, 20, 10, 5]);
});

test("dayXp counts only finished tasks, and totals XP per category", () => {
  const earned = X.dayXp({
    tasks: [task(1, "fitness"), task(3, "fitness"), task(2, null), task(1, "learning", false)],
    dayComplete: false,
    streakDays: 0,
  });
  assert.deepEqual(earned, { tasks: 60, topThree: 0, streak: 0, focus: 0, total: 60, byCategory: { fitness: 40 }, count: 3 });
});

test("finishing the Top 3 earns +25, and a streak milestone pays on the day it's reached", () => {
  const tasks = [task(4), task(4), task(4)];
  assert.equal(X.dayXp({ tasks, dayComplete: true, streakDays: 1 }).total, 15 + 25);
  assert.equal(X.dayXp({ tasks, dayComplete: true, streakDays: 3 }).streak, 50);
  assert.equal(X.dayXp({ tasks, dayComplete: true, streakDays: 4 }).streak, 0);
  assert.equal(X.dayXp({ tasks, dayComplete: true, streakDays: 7 }).streak, 100);
  assert.equal(X.dayXp({ tasks, dayComplete: true, streakDays: 30 }).streak, 300);
  assert.equal(X.dayXp({ tasks, dayComplete: false, streakDays: 7 }).streak, 0);
});

test("levels get steeper: 100 XP to level 2, 283 more to level 3", () => {
  assert.deepEqual([1, 2, 3, 4].map(X.xpToNext), [100, 283, 520, 800]);
  assert.deepEqual(X.levelInfo(0), { level: 1, xpIntoLevel: 0, xpForNext: 100, progress: 0 });
  assert.equal(X.levelInfo(99).level, 1);
  assert.equal(X.levelInfo(100).level, 2);
  assert.deepEqual(X.levelInfo(400), { level: 3, xpIntoLevel: 17, xpForNext: 520, progress: 17 / 520 });
  assert.equal(X.levelInfo(-5).level, 1);
});

test("bankDay adds a day once, and never an earlier day", () => {
  const earned = { total: 40, byCategory: { social: 40 }, count: 2 };
  const g1 = X.bankDay(X.createGame(), "2026-12-11", earned);
  assert.deepEqual(g1, { xp: 40, byCategory: { social: 40 }, tasksDone: 2, bossesDefeated: 0, loot: [], bankedDate: "2026-12-11" });
  assert.equal(X.bankDay(g1, "2026-12-11", earned), g1);
  assert.equal(X.bankDay(g1, "2026-12-10", earned), g1);
  assert.equal(X.bankDay(g1, DAY, earned).xp, 80);
});

// ---- logic.js: XP in the task state ----

function stateWith(tasks, date = DAY) {
  let s = L.createState(date);
  tasks.forEach((t, i) => {
    s = L.addTask(s, t.text, String(i));
    s = L.setPriority(s, String(i), t.priority ?? 4);
    s = L.setCategory(s, String(i), t.category ?? null);
    if (t.done) s = L.toggleTask(s, String(i));
  });
  return s;
}

test("unchecking a task takes its XP back, so toggling can't farm XP", () => {
  let s = stateWith([{ text: "Gym", priority: 1, category: "fitness" }]);
  assert.equal(L.totalXp(s), 0);
  s = L.toggleTask(s, "0");
  assert.equal(L.totalXp(s), 30);
  for (let i = 0; i < 10; i++) s = L.toggleTask(s, "0");
  assert.equal(L.totalXp(s), 30);
  s = L.toggleTask(s, "0");
  assert.equal(L.totalXp(s), 0);
});

test("every task earns XP, but only the Top 3 earn the bonus", () => {
  const s = stateWith([
    { text: "a", done: true }, { text: "b", done: true }, { text: "c" }, { text: "d", priority: 1, done: true },
  ]);
  assert.deepEqual(L.todayXp(s), { tasks: 40, topThree: 0, streak: 0, focus: 0, total: 40, byCategory: {}, count: 3 });
  const all = L.toggleTask(s, "2");
  assert.equal(L.todayXp(all).topThree, 25);
  assert.equal(L.totalXp(all), 45 + 25);
});

test("at midnight the day's XP is banked and finished tasks are cleared", () => {
  let s = stateWith([
    { text: "a", priority: 2, category: "learning", done: true },
    { text: "b", category: "learning", done: true },
    { text: "c", done: true },
    { text: "d" },
  ], "2026-12-11");
  const before = L.totalXp(s); // 20 + 5 + 5 + 25 bonus = 55
  assert.equal(before, 55);

  s = L.startDay(s, DAY);
  assert.deepEqual(s.game, { xp: 55, byCategory: { learning: 25 }, tasksDone: 3, bossesDefeated: 0, loot: [], bankedDate: "2026-12-11" });
  assert.equal(L.totalXp(s), 55); // nothing lost, nothing counted twice
  assert.deepEqual(s.day.tasks.map((t) => t.text), ["d"]);
  assert.equal(L.startDay(s, DAY), s);
});

test("the streak bonus is paid on the day the streak reaches 3", () => {
  let s = stateWith([{ text: "a", done: true }, { text: "b", done: true }, { text: "c", done: true }], "2026-12-11");
  s = { ...s, completedDays: ["2026-12-09", "2026-12-10", ...s.completedDays] };
  assert.equal(L.todayXp(s).streak, 50);
  assert.equal(L.startDay(s, DAY).game.xp, 15 + 25 + 50);
});

test("categoryXp adds today's XP to what's banked", () => {
  let s = stateWith([{ text: "Run", priority: 1, category: "fitness", done: true }]);
  s = { ...s, game: { xp: 100, byCategory: { fitness: 60, social: 40 }, tasksDone: 4, bankedDate: "2026-12-11" } };
  assert.deepEqual(L.categoryXp(s), { fitness: 90, social: 40 });
});

test("isValidState rejects a bad game object", () => {
  const good = L.createState(DAY);
  const withGame = (game) => ({ ...good, game: { ...good.game, ...game } });
  assert.equal(L.isValidState(good), true);
  assert.equal(L.isValidState({ ...good, game: undefined }), false);
  assert.equal(L.isValidState(withGame({ xp: 500, byCategory: { fitness: 300, social: 0 }, bankedDate: DAY })), true);
  assert.equal(L.isValidState(withGame({ xp: -1 })), false);
  assert.equal(L.isValidState(withGame({ xp: 1.5 })), false);
  assert.equal(L.isValidState(withGame({ xp: Infinity })), false);
  assert.equal(L.isValidState(withGame({ bankedDate: "yesterday" })), false);
  assert.equal(L.isValidState(withGame({ byCategory: { cooking: 5 } })), false);
  assert.equal(L.isValidState(withGame({ byCategory: { gym: 5 } })), false); // alias, not an id
  assert.equal(L.isValidState(withGame({ byCategory: { fitness: "5" } })), false);
  assert.equal(L.isValidState(withGame({ byCategory: [] })), false);
});

test("v2 data migrates to the current version with XP at zero", () => {
  const v2 = { version: 2, day: { date: DAY, tasks: [] }, completedDays: ["2026-12-11"] };
  const v3 = L.migrate(v2, DAY);
  assert.equal(v3.version, L.STATE_VERSION);
  assert.deepEqual(v3.game, { xp: 0, byCategory: {}, tasksDone: 0, bossesDefeated: 0, loot: [], bankedDate: null });
  assert.deepEqual(v3.completedDays, ["2026-12-11"]);
});

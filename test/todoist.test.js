import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../src/logic.js";

const DAY = "2026-12-12";
const remote = (id, content, priority = 1) => ({ id, content, priority });

test("Todoist priorities map onto ours (4 urgent → p1)", () => {
  assert.deepEqual([4, 3, 2, 1].map(L.fromTodoistPriority), [1, 2, 3, 4]);
  assert.equal(L.fromTodoistPriority(undefined), 4);
});

test("today's Todoist tasks join the list once, linked by id", () => {
  let s = L.addTask(L.createState(DAY), "Local one");
  const r = L.mergeTodoistToday(s, [remote("111", "Pay rent", 4), remote("222", "  Email   Sam ")]);
  s = r.state;
  assert.deepEqual(s.day.tasks.map((t) => [t.text, t.priority, t.todoistId]), [
    ["Local one", 4, undefined], ["Pay rent", 1, "111"], ["Email Sam", 4, "222"],
  ]);
  assert.ok(L.isValidState(s));
  assert.deepEqual([r.close, r.missing], [[], []]);
  assert.equal(L.mergeTodoistToday(s, [remote("111", "Pay rent", 4), remote("222", "Email Sam")]).state, s, "nothing new");
});

test("a Todoist task deleted here isn't pulled back today", () => {
  let s = L.mergeTodoistToday(L.createState(DAY), [remote("111", "Pay rent")]).state;
  s = L.removeTask(s, s.day.tasks[0].id);
  assert.deepEqual(s.day.todoistSkip, ["111"]);
  assert.equal(L.mergeTodoistToday(s, [remote("111", "Pay rent")]).state.day.tasks.length, 0);
  assert.ok(L.isValidState(s));
  assert.equal(L.startDay(s, "2026-12-13").day.todoistSkip, undefined, "a new day forgets the list");
});

test("completing here is pushed; completing or moving in Todoist comes back", () => {
  let s = L.mergeTodoistToday(L.createState(DAY), [remote("111", "Pay rent"), remote("222", "Email Sam"), remote("333", "Gym")]).state;
  const before = s;
  s = L.toggleTask(s, s.day.tasks[0].id);
  assert.deepEqual(L.todoistChanges(before, s), [{ id: "111", done: true }]);
  assert.deepEqual(L.todoistChanges(s, L.toggleTask(s, s.day.tasks[0].id)), [{ id: "111", done: false }]);

  // Todoist now lists only 111 (the close didn't reach it) and 333.
  const r = L.mergeTodoistToday(s, [remote("111", "Pay rent"), remote("333", "Gym")]);
  assert.deepEqual(r.close, ["111"]);
  assert.deepEqual(r.missing, ["222"]);
  const done = L.resolveTodoistMissing(r.state, { 222: "done" });
  assert.equal(done.day.tasks.find((t) => t.todoistId === "222").done, true);
  const moved = L.resolveTodoistMissing(r.state, { 222: "moved" });
  assert.equal(moved.day.tasks.some((t) => t.todoistId === "222"), false);
});

test("a Todoist project imports as a boss with linked steps; done in Todoist hits it", () => {
  const tasks = Array.from({ length: 30 }, (_, i) => remote(`t${i}`, `Step ${i}`, i === 0 ? 4 : 1));
  let s = L.importTodoistProject(L.createState(DAY), { id: "p9", name: "Kitchen remodel" }, tasks, "kitchen");
  const p = s.projects[0];
  assert.equal(p.todoistId, "p9");
  assert.equal(p.steps.length, 25);
  assert.deepEqual([p.steps[0].priority, p.steps[0].todoistId], [1, "t0"]);
  assert.ok(L.isValidState(s));
  assert.ok(L.hasTodoistProject(s, "p9"));
  assert.equal(L.importTodoistProject(s, { id: "p9", name: "Again" }, tasks), s, "imported once");

  const before = s;
  const r = L.mergeTodoistProject(s, "kitchen", p.steps.slice(1).map((st) => st.todoistId));
  assert.equal(r.state.projects[0].steps[0].done, true);
  assert.deepEqual(L.todoistChanges(before, r.state), [{ id: "t0", done: true }], "the page skips pushing merges");
  // Done here, still open there: close again.
  const r2 = L.mergeTodoistProject(r.state, "kitchen", ["t0", ...p.steps.slice(1).map((st) => st.todoistId)]);
  assert.deepEqual(r2.close, ["t0"]);

  // All done in Todoist: the boss is defeated.
  const all = L.mergeTodoistProject(s, "kitchen", []).state;
  assert.equal(all.projects.length, 0);
  assert.equal(all.trophies.length, 1);
});

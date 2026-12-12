import { test } from "node:test";
import assert from "node:assert/strict";
import * as L from "../src/logic.js";

const DAY = "2026-12-12";

function fullDay(date, doneCount = 3) {
  let s = L.createState(date);
  for (const id of ["a", "b", "c"]) s = L.addTask(s, `task ${id}`, id);
  for (const id of ["a", "b", "c"].slice(0, doneCount)) s = L.toggleTask(s, id);
  return s;
}

test("dateKey and addDays handle month and year edges", () => {
  assert.equal(L.dateKey(new Date(2026, 0, 5)), "2026-01-05");
  assert.equal(L.addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(L.addDays("2026-03-01", -1), "2026-02-28");
});

test("addTask trims, ignores blanks, and caps at MAX_TASKS", () => {
  let s = L.createState(DAY);
  s = L.addTask(s, "   ");
  assert.equal(s.day.tasks.length, 0);
  s = L.addTask(s, "  one  ", "1");
  assert.equal(s.day.tasks[0].text, "one");
  for (let i = 0; i < L.MAX_TASKS + 2; i++) s = L.addTask(s, `task ${i}`);
  assert.equal(s.day.tasks.length, L.MAX_TASKS);
});

test("an event can be added as a task only once", () => {
  let s = L.addTask(L.createState(DAY), "Standup", "1", { eventId: "outlook:abc" });
  assert.equal(s.day.tasks[0].eventId, "outlook:abc");
  assert.equal(L.hasEventTask(s, "outlook:abc"), true);
  assert.equal(L.addTask(s, "Standup again", "2", { eventId: "outlook:abc" }), s);
  s = L.removeTask(s, "1");
  assert.equal(L.hasEventTask(s, "outlook:abc"), false); // removed: can be added again
});

test("moveTask swaps neighbours and ignores moves off either end", () => {
  let s = fullDay(DAY, 0);
  s = L.addTask(s, "later", "d");
  s = L.moveTask(s, "d", -1); // promote into the Top 3
  assert.deepEqual(s.day.tasks.map((t) => t.id), ["a", "b", "d", "c"]);
  assert.deepEqual(L.focusTasks(s.day).map((t) => t.id), ["a", "b", "d"]);
  assert.equal(L.moveTask(s, "a", -1), s);
  assert.equal(L.moveTask(s, "c", 1), s);
  assert.equal(L.moveTask(s, "missing", 1), s);
});

test("editTask with empty text removes the task", () => {
  let s = L.addTask(L.createState(DAY), "one", "1");
  s = L.editTask(s, "1", "renamed");
  assert.equal(s.day.tasks[0].text, "renamed");
  assert.equal(L.editTask(s, "1", " renamed "), s); // unchanged text: same state object
  s = L.editTask(s, "1", "  ");
  assert.equal(s.day.tasks.length, 0);
});

test("moveTaskTo puts the task at the drop position and clamps to the list", () => {
  let s = fullDay(DAY, 0);
  s = L.addTask(L.addTask(s, "d", "d"), "e", "e"); // a b c | d e
  const ids = (st) => st.day.tasks.map((t) => t.id);
  assert.deepEqual(ids(L.moveTaskTo(s, "e", 0)), ["e", "a", "b", "c", "d"]); // dragged to the top
  assert.deepEqual(ids(L.moveTaskTo(s, "e", 2)), ["a", "b", "e", "c", "d"]); // into the Top 3
  assert.deepEqual(ids(L.moveTaskTo(s, "a", 3)), ["b", "c", "d", "a", "e"]); // out of the Top 3
  assert.deepEqual(ids(L.moveTaskTo(s, "a", 99)), ["b", "c", "d", "e", "a"]);
  assert.deepEqual(ids(L.moveTaskTo(s, "c", -5)), ["c", "a", "b", "d", "e"]);
  assert.equal(L.moveTaskTo(s, "c", 2), s); // dropped where it already was
  assert.equal(L.moveTaskTo(s, "missing", 0), s);
});

test("day is complete only with 3 tasks all done, and unchecking undoes it", () => {
  assert.equal(L.isDayComplete(fullDay(DAY, 2).day), false);
  let s = fullDay(DAY);
  assert.deepEqual(s.completedDays, [DAY]);
  s = L.toggleTask(s, "a");
  assert.deepEqual(s.completedDays, []);
});

test("only the Top 3 count: extra tasks don't block or earn the day", () => {
  let s = L.addTask(fullDay(DAY), "extra", "d"); // Top 3 done, extra not done
  assert.equal(L.isDayComplete(s.day), true);
  assert.deepEqual(s.completedDays, [DAY]);
  s = L.moveTask(s, "d", -1); // an undone task moved into the Top 3
  assert.equal(L.isDayComplete(s.day), false);
  assert.deepEqual(s.completedDays, []);
});

test("streak counts consecutive complete days and survives an unfinished today", () => {
  const s = { ...L.createState(DAY), completedDays: ["2026-12-09", "2026-12-10", "2026-12-11"] };
  assert.equal(L.streak(s, DAY), 3); // today not done yet: yesterday's streak still alive
  assert.equal(L.streak({ ...s, completedDays: [...s.completedDays, DAY] }, DAY), 4);
  assert.equal(L.streak(s, "2026-12-13"), 0); // missed the 12th
});

test("startDay drops finished tasks on a new date but keeps history", () => {
  const s = L.startDay(fullDay("2026-12-11"), DAY);
  assert.equal(s.day.date, DAY);
  assert.equal(s.day.tasks.length, 0);
  assert.deepEqual(s.completedDays, ["2026-12-11"]);
  assert.equal(L.streak(s, DAY), 1);
});

test("startDay carries unfinished tasks over, in order, without their event link", () => {
  let s = fullDay("2026-12-11", 0); // a b c, none done
  s = L.addTask(s, "Dentist", "d", { eventId: "outlook:xyz" });
  s = L.addTask(s, "e", "e");
  s = L.toggleTask(L.toggleTask(s, "a"), "e"); // finished: a, e

  const next = L.startDay(s, DAY);
  assert.deepEqual(next.day.tasks.map((t) => t.id), ["b", "c", "d"]); // d moved up into the Top 3
  assert.ok(next.day.tasks.every((t) => t.done === false));
  assert.equal(next.day.tasks[2].eventId, undefined);
  assert.equal(next.day.tasks[2].text, "Dentist");
  assert.equal(L.isValidState(next), true);
  assert.deepEqual(next.completedDays, []); // the 11th wasn't complete, and carrying doesn't change that
});

test("startDay carries from the last day used, even after skipped days", () => {
  const s = L.addTask(L.createState("2026-12-08"), "Old task", "x");
  assert.deepEqual(L.startDay(s, DAY).day.tasks.map((t) => t.text), ["Old task"]);
});

test("startDay on the same day changes nothing", () => {
  const s = fullDay(DAY, 1);
  assert.equal(L.startDay(s, DAY), s);
});

test("isValidState accepts real states and rejects corrupt ones", () => {
  const good = fullDay(DAY);
  assert.equal(L.isValidState(good), true);
  assert.equal(L.isValidState(L.createState(DAY)), true);
  assert.equal(L.isValidState(L.addTask(good, "from calendar", "e", { eventId: "google:1" })), true);

  const withDay = (day) => ({ ...good, day: { ...good.day, ...day } });
  const task = good.day.tasks[0];
  const tooMany = Array.from({ length: L.MAX_TASKS + 1 }, (_, i) => ({ ...task, id: `t${i}` }));
  const corrupt = {
    "null": null,
    "array": [],
    "wrong version": { ...good, version: "1" },
    "missing day": { ...good, day: undefined },
    "bad date": withDay({ date: "12/12/2026" }),
    "tasks not an array": withDay({ tasks: {} }),
    "too many tasks": withDay({ tasks: tooMany }),
    "eventId not a string": withDay({ tasks: [{ ...task, eventId: 42 }] }),
    "null task": withDay({ tasks: [null] }),
    "blank text": withDay({ tasks: [{ ...task, text: "  " }] }),
    "done as string": withDay({ tasks: [{ ...task, done: "true" }] }),
    "duplicate ids": withDay({ tasks: [task, { ...task, text: "copy" }] }),
    "bad completed day": { ...good, completedDays: [DAY, 20261211] },
  };
  for (const [name, state] of Object.entries(corrupt)) {
    assert.equal(L.isValidState(state), false, name);
  }
});

test("migrate replaces a corrupt current-version state with a fresh one", () => {
  const s = L.migrate({ version: L.STATE_VERSION, day: { date: DAY, tasks: "oops" } }, DAY);
  assert.deepEqual(s, L.createState(DAY));
});

test("migrate starts fresh on missing or unknown data", () => {
  assert.equal(L.migrate(undefined, DAY).version, L.STATE_VERSION);
  assert.equal(L.migrate({ version: 999 }, DAY).day.tasks.length, 0);
  const s = fullDay(DAY);
  assert.equal(L.migrate(s, DAY), s);
});

// ---- v2: priority and category ----

test("new tasks default to no priority and no category", () => {
  const [task] = L.addTask(L.createState(DAY), "Plain", "1").day.tasks;
  assert.equal(task.priority, L.DEFAULT_PRIORITY);
  assert.equal(task.category, null);
  assert.equal(L.createState(DAY).version, L.STATE_VERSION);
});

test("parseTaskInput pulls out p1–p4 and #category (or an alias)", () => {
  assert.deepEqual(L.parseTaskInput("Gym session #workout p1"), { text: "Gym session", priority: 1, category: "fitness" });
  assert.deepEqual(L.parseTaskInput("p3 Read chapter 4 #LEARNING"), { text: "Read chapter 4", priority: 3, category: "learning" });
  assert.deepEqual(L.parseTaskInput("Call #mom about p2p"), { text: "Call #mom about p2p" }); // unknown tag, not a shortcut
  assert.deepEqual(L.parseTaskInput("Pay rent p1 p2"), { text: "Pay rent", priority: 2 }); // last one wins
  assert.deepEqual(L.parseTaskInput("  p5  "), { text: "p5" }); // only p1–p4
});

test("addTask applies typed shortcuts, but takes calendar event titles as-is", () => {
  let s = L.addTask(L.createState(DAY), "Run 5k #fitness p1", "1");
  assert.deepEqual(s.day.tasks[0], { id: "1", text: "Run 5k", done: false, priority: 1, category: "fitness" });

  s = L.addTask(s, "Sprint review p1 #planning", "2", { eventId: "google:x" });
  assert.equal(s.day.tasks[1].text, "Sprint review p1 #planning");
  assert.equal(s.day.tasks[1].priority, L.DEFAULT_PRIORITY);

  assert.equal(L.addTask(s, "p1 #fitness", "3").day.tasks.length, 2); // nothing but shortcuts: no task
});

test("setPriority and setCategory validate their input", () => {
  let s = L.addTask(L.createState(DAY), "Task", "1");
  s = L.setPriority(s, "1", 2);
  s = L.setCategory(s, "1", "social");
  assert.equal(s.day.tasks[0].priority, 2);
  assert.equal(s.day.tasks[0].category, "social");

  assert.equal(L.setPriority(s, "1", 9), s);
  assert.equal(L.setCategory(s, "1", "cooking"), s);
  assert.equal(L.setPriority(s, "1", 2), s); // unchanged: same object
  assert.equal(L.setCategory(s, "1", null).day.tasks[0].category, null);
});

test("editTask applies shortcuts, and shortcut-only text keeps the old text", () => {
  let s = L.addTask(L.createState(DAY), "Write essay", "1");
  s = L.editTask(s, "1", "Write essay draft p2");
  assert.deepEqual(s.day.tasks[0], { id: "1", text: "Write essay draft", done: false, priority: 2, category: null });
  s = L.editTask(s, "1", "#learning");
  assert.equal(s.day.tasks[0].text, "Write essay draft");
  assert.equal(s.day.tasks[0].category, "learning");
});

test("priority and category carry over to the next day", () => {
  const s = L.addTask(L.createState("2026-12-11"), "Stretch p2 #health", "1");
  assert.deepEqual(L.startDay(s, DAY).day.tasks[0], {
    id: "1", text: "Stretch", done: false, priority: 2, category: "health",
  });
});

test("migrate upgrades v1 data: tasks get no priority and no category", () => {
  const v1 = {
    version: 1,
    day: { date: DAY, tasks: [{ id: "a", text: "Old", done: true, eventId: "outlook:x" }] },
    completedDays: ["2026-12-11"],
  };
  const v2 = L.migrate(v1, DAY);
  assert.equal(v2.version, L.STATE_VERSION);
  assert.deepEqual(v2.game, { xp: 0, byCategory: {}, tasksDone: 0, bossesDefeated: 0, loot: [], bankedDate: null });
  assert.deepEqual([v2.projects, v2.trophies], [[], []]);
  assert.equal(v2.hero, null);
  assert.deepEqual(v2.day.tasks[0], { id: "a", text: "Old", done: true, eventId: "outlook:x", priority: 4, category: null });
  assert.deepEqual(v2.completedDays, ["2026-12-11"]);
  assert.equal(L.isValidState(v2), true);
});

test("isValidState rejects a bad priority or category", () => {
  const good = L.addTask(L.createState(DAY), "Task", "1");
  const withTask = (changes) => ({ ...good, day: { ...good.day, tasks: [{ ...good.day.tasks[0], ...changes }] } });
  assert.equal(L.isValidState(withTask({ priority: 0 })), false);
  assert.equal(L.isValidState(withTask({ priority: "1" })), false);
  assert.equal(L.isValidState(withTask({ priority: undefined })), false);
  assert.equal(L.isValidState(withTask({ category: "cooking" })), false);
  assert.equal(L.isValidState(withTask({ category: undefined })), false);
});

test("isNewerVersion spots data from a newer version of the extension", () => {
  assert.equal(L.isNewerVersion({ version: L.STATE_VERSION + 1 }), true);
  assert.equal(L.isNewerVersion({ version: L.STATE_VERSION }), false);
  assert.equal(L.isNewerVersion({ version: 1 }), false);
  assert.equal(L.isNewerVersion(undefined), false);
});

test("every category in task-options.json has a stat and unique aliases", () => {
  const stats = new Set(["STR", "INT", "CHA", "WIS", "VIT"]);
  const words = L.CATEGORIES.flatMap((c) => [c.id, ...c.aliases]);
  assert.equal(new Set(words).size, words.length, "an alias is used twice");
  for (const c of L.CATEGORIES) assert.ok(stats.has(c.stat), `${c.id} has stat ${c.stat}`);
  assert.deepEqual(L.PRIORITIES.map((p) => p.id), [1, 2, 3, 4]);
});

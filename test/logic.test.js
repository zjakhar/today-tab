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

test("addTask trims, ignores blanks, and caps at 3", () => {
  let s = L.createState(DAY);
  s = L.addTask(s, "   ");
  assert.equal(s.day.tasks.length, 0);
  s = L.addTask(s, "  one  ", "1");
  assert.equal(s.day.tasks[0].text, "one");
  s = L.addTask(L.addTask(L.addTask(s, "two"), "three"), "four");
  assert.equal(s.day.tasks.length, 3);
});

test("editTask with empty text removes the task", () => {
  let s = L.addTask(L.createState(DAY), "one", "1");
  s = L.editTask(s, "1", "renamed");
  assert.equal(s.day.tasks[0].text, "renamed");
  s = L.editTask(s, "1", "  ");
  assert.equal(s.day.tasks.length, 0);
});

test("day is complete only with 3 tasks all done, and unchecking undoes it", () => {
  assert.equal(L.isDayComplete(fullDay(DAY, 2).day), false);
  let s = fullDay(DAY);
  assert.deepEqual(s.completedDays, [DAY]);
  s = L.toggleTask(s, "a");
  assert.deepEqual(s.completedDays, []);
});

test("streak counts consecutive complete days and survives an unfinished today", () => {
  const s = { ...L.createState(DAY), completedDays: ["2026-12-09", "2026-12-10", "2026-12-11"] };
  assert.equal(L.streak(s, DAY), 3); // today not done yet: yesterday's streak still alive
  assert.equal(L.streak({ ...s, completedDays: [...s.completedDays, DAY] }, DAY), 4);
  assert.equal(L.streak(s, "2026-12-13"), 0); // missed the 12th
});

test("startDay clears tasks on a new date but keeps history", () => {
  const s = L.startDay(fullDay("2026-12-11"), DAY);
  assert.equal(s.day.date, DAY);
  assert.equal(s.day.tasks.length, 0);
  assert.deepEqual(s.completedDays, ["2026-12-11"]);
  assert.equal(L.streak(s, DAY), 1);
});

test("isValidState accepts real states and rejects corrupt ones", () => {
  const good = fullDay(DAY);
  assert.equal(L.isValidState(good), true);
  assert.equal(L.isValidState(L.createState(DAY)), true);

  const withDay = (day) => ({ ...good, day: { ...good.day, ...day } });
  const task = good.day.tasks[0];
  const corrupt = {
    "null": null,
    "array": [],
    "wrong version": { ...good, version: "1" },
    "missing day": { ...good, day: undefined },
    "bad date": withDay({ date: "12/12/2026" }),
    "tasks not an array": withDay({ tasks: {} }),
    "too many tasks": withDay({ tasks: [...good.day.tasks, { ...task, id: "d" }] }),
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

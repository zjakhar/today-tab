import { test } from "node:test";
import assert from "node:assert/strict";
import * as F from "../src/focus.js";
import * as L from "../src/logic.js";
import * as X from "../src/xp.js";

const DAY = "2026-12-12";
const NINE_AM = new Date(2026, 11, 12, 9, 0).getTime();

test("a session ends after its minutes; the clock counts down", () => {
  const s = F.startSession({ id: "f1", taskId: "t1", text: "Write intro", minutes: 25, now: NINE_AM });
  assert.ok(F.isValidSession(s));
  assert.equal(F.remaining(s, NINE_AM), 25 * 60_000);
  assert.equal(F.formatClock(F.remaining(s, NINE_AM + 61_000)), "23:59");
  assert.equal(F.remaining(s, NINE_AM + 30 * 60_000), 0);
  assert.equal(F.formatClock(0), "0:00");
  assert.ok(!F.isValidSession({ ...s, id: "BAD ID" }));
});

test("finishing records the local day it ended, once per id, in a short list", () => {
  const s = F.startSession({ id: "f1", text: "x", minutes: 25, now: NINE_AM });
  let done = F.finishSession(undefined, s);
  assert.deepEqual(done, [{ id: "f1", date: DAY, text: "x", minutes: 25 }]);
  done = F.finishSession(done, s);
  assert.equal(done.length, 1);
  const late = F.startSession({ id: "f2", text: "", minutes: 50, now: new Date(2026, 11, 12, 23, 40).getTime() });
  assert.equal(F.finishSession([], late)[0].date, "2026-12-13"); // ended after midnight
  for (let i = 0; i < 30; i++) done = F.finishSession(done, { ...s, id: `g${i}` });
  assert.equal(done.length, 20);
  assert.match(F.notificationFor(s).message, /25 minutes on "x"/);
});

test("finished sessions give bonus XP today, each counted once, up to 4 a day", () => {
  let s = L.createState(DAY);
  assert.equal(L.todayXp(s).focus, 0);
  const done = [{ id: "f1", date: DAY }, { id: "f2", date: DAY }, { id: "old", date: "2026-12-11" }];
  s = L.creditFocus(s, done);
  assert.deepEqual(s.day.focusSessions, ["f1", "f2"]);
  assert.equal(L.todayXp(s).focus, 30);
  assert.equal(L.creditFocus(s, done), s, "already credited: same state back");
  assert.ok(L.isValidState(s));
  s = L.creditFocus(s, ["f3", "f4", "f5", "f6"].map((id) => ({ id, date: DAY })));
  assert.equal(L.focusCount(s), 6);
  assert.equal(L.todayXp(s).focus, 60, "capped at 4 sessions");
  assert.equal(X.dayXp({ tasks: [], dayComplete: false, streakDays: 0, focusSessions: 2 }).total, 30);
});

test("focus XP is banked with the day, and the next day starts with none", () => {
  let s = L.creditFocus(L.createState(DAY), [{ id: "f1", date: DAY }]);
  s = L.startDay(s, "2026-12-13");
  assert.equal(s.game.xp, 15);
  assert.equal(L.focusCount(s), 0);
  assert.ok(L.isValidState(s));
});

test("v6 data migrates to the current version unchanged apart from the version", () => {
  const v6 = { ...L.createState(DAY), version: 6 };
  delete v6.day.focusSessions;
  const v7 = L.migrate(v6, DAY);
  assert.equal(v7.version, L.STATE_VERSION);
  assert.deepEqual(v7.day, v6.day);
});

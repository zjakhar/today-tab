import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as L from "../src/logic.js";

// A stand-in for chrome.storage, installed before storage.js loads (it checks for chrome once).
const fake = { sync: {}, local: {}, setCalls: 0, failNext: false, listeners: [] };
const area = (name) => ({
  async get(keys) {
    const list = Array.isArray(keys) ? keys : [keys];
    return Object.fromEntries(list.filter((k) => k in fake[name]).map((k) => [k, structuredClone(fake[name][k])]));
  },
  async set(items) {
    if (name === "sync") {
      fake.setCalls++;
      if (fake.failNext) {
        fake.failNext = false;
        throw new Error("MAX_WRITE_OPERATIONS_PER_MINUTE quota exceeded");
      }
    }
    Object.assign(fake[name], structuredClone(items));
  },
  async remove(key) {
    delete fake[name][key];
  },
});
globalThis.chrome = {
  storage: {
    sync: area("sync"),
    local: area("local"),
    onChanged: { addListener: (fn) => fake.listeners.push(fn) },
  },
};
const S = await import("../src/storage.js");

beforeEach(() => {
  fake.sync = {};
  fake.local = {};
  fake.setCalls = 0;
  fake.failNext = false;
});

const DAY = "2026-12-12";
const sample = () => L.addTask(L.createState(DAY), "Write report", "a");

test("toSyncItems / fromSyncItems round-trip the state as two items", () => {
  const state = { ...sample(), completedDays: ["2026-12-10", "2026-12-11"] };
  const items = S.toSyncItems(state);
  assert.deepEqual(Object.keys(items).sort(), ["todayTab", "todayTabHistory"]);
  assert.equal(items.todayTab.completedDays, undefined);
  assert.deepEqual(S.fromSyncItems(items), state);
  assert.equal(S.fromSyncItems({}), undefined);
});

test("fromSyncItems also reads the old single-item shape", () => {
  const old = { ...sample(), completedDays: ["2026-12-11"] };
  assert.deepEqual(S.fromSyncItems({ todayTab: old }), old);
});

test("the largest possible state fits sync's per-item quota", async () => {
  let state = L.createState(DAY);
  for (let i = 0; i < L.MAX_TASKS; i++) {
    // Longest text the UI allows, plus an Outlook-length event ID.
    state = L.addTask(state, "x".repeat(120), `id${i}`, { eventId: `outlook:${"A".repeat(200)}${i}` });
  }
  const days = Array.from({ length: 400 }, (_, i) => L.addDays(DAY, -i - 1)).reverse();
  // A game with the largest possible numbers in every category.
  const big = Number.MAX_SAFE_INTEGER;
  const byCategory = Object.fromEntries(L.CATEGORIES.map((c) => [c.id, big]));
  state = { ...state, completedDays: days, game: { xp: big, byCategory, tasksDone: big, bankedDate: DAY } };
  // A hero with the longest name and every title.
  const H = await import("../src/hero.js");
  const look = Object.fromEntries(Object.entries(H.LOOK).map(([k, v]) => [k, v[0]]));
  const titles = H.TITLES.map((t) => t.id);
  state = { ...state, hero: { name: "W".repeat(H.NAME_MAX), classId: "warrior", look, titles, activeTitle: titles.at(-1) } };
  assert.equal(L.isValidState(state), true);

  for (const [key, value] of Object.entries(S.toSyncItems(state))) {
    const size = S.itemSize(key, value);
    assert.ok(size < S.SYNC_QUOTA_BYTES_PER_ITEM, `${key} is ${size} bytes`);
  }
});

test("rapid saves become a single write of the newest state", async () => {
  let state = sample();
  const saves = [];
  for (let i = 0; i < 20; i++) {
    state = L.addTask(state, `task ${i}`);
    saves.push(S.save(state));
  }
  await S.flush();
  await Promise.all(saves);
  assert.equal(fake.setCalls, 1);
  assert.deepEqual(S.fromSyncItems(fake.sync), state);
});

test("a failed write is kept and retried, not lost", async () => {
  fake.failNext = true;
  S.save(sample());
  await S.flush(); // fails: quota
  assert.equal(fake.sync.todayTab, undefined);
  await S.flush(); // the retry
  assert.deepEqual(S.fromSyncItems(fake.sync), sample());
});

test("load moves v1.x data from storage.local to sync, once", async () => {
  const old = { ...sample(), completedDays: ["2026-12-11"] };
  fake.local.todayTab = old;
  assert.deepEqual(await S.load(), old);
  assert.deepEqual(S.fromSyncItems(fake.sync), old);
  assert.equal(fake.local.todayTab, undefined);

  fake.setCalls = 0;
  assert.deepEqual(await S.load(), old); // now read straight from sync
  assert.equal(fake.setCalls, 0);
});

test("calendar cache and Outlook tokens stay in storage.local", async () => {
  await S.saveOutlookAuth({ accessToken: "secret" });
  await S.saveCalendar({ outlook: { events: [] } });
  assert.deepEqual(Object.keys(fake.sync), []);
  assert.deepEqual(Object.keys(fake.local).sort(), ["todayTabCalendar", "todayTabOutlookAuth"]);
});

test("onExternalChange ignores this tab's own writes but reports other changes", async () => {
  const seen = [];
  S.onExternalChange((state) => seen.push(state));
  const fire = () => Promise.all(fake.listeners.map((fn) => fn({ todayTab: {} }, "sync")));
  const settle = () => new Promise((r) => setTimeout(r, 10));

  S.save(sample());
  await S.flush();
  await fire();
  await settle();
  assert.equal(seen.length, 0); // echo of our own write

  // Another computer writes something different.
  const theirs = L.addTask(sample(), "From laptop", "b");
  Object.assign(fake.sync, S.toSyncItems(theirs));
  await fire();
  await settle();
  assert.deepEqual(seen, [theirs]);
});

// Keep this test last: once locked, storage.js stays locked for the rest of this file.
test("a save never overwrites data written by a newer version", async () => {
  const newer = { version: L.STATE_VERSION + 1, day: { date: DAY, tasks: [] }, futureField: true };
  let warned = 0;
  S.onNewerVersion(() => warned++);

  // Another computer, on a newer version, syncs its data here.
  fake.sync.todayTab = structuredClone(newer);
  for (const fn of fake.listeners) fn({ todayTab: { newValue: structuredClone(newer) } }, "sync");

  S.save(sample());
  await S.flush();
  assert.equal(warned, 1);
  assert.deepEqual(fake.sync.todayTab, newer); // untouched
  assert.equal(fake.setCalls, 0);

  S.save(sample()); // locked now: ignored
  await S.flush();
  assert.equal(fake.setCalls, 0);
});

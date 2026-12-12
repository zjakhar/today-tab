import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import * as L from "../src/logic.js";

// A stand-in for chrome.storage, installed before storage.js loads (it checks for chrome once).
const fake = { sync: {}, local: {}, setCalls: 0, failNext: false, listeners: [], removed: [] };
const area = (name) => ({
  async get(keys) {
    const list = keys === null ? Object.keys(fake[name]) : Array.isArray(keys) ? keys : [keys];
    return Object.fromEntries(list.filter((k) => k in fake[name]).map((k) => [k, structuredClone(fake[name][k])]));
  },
  async set(items) {
    if (name === "sync") {
      fake.setCalls++;
      if (fake.failNext) {
        fake.failNext = false;
  fake.removed = [];
        throw new Error("MAX_WRITE_OPERATIONS_PER_MINUTE quota exceeded");
      }
    }
    Object.assign(fake[name], structuredClone(items));
  },
  async remove(keys) {
    for (const key of [keys].flat()) delete fake[name][key];
    if (name === "sync") fake.removed.push(...[keys].flat());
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

test("toSyncItems / fromSyncItems round-trip the state: small parts, history, trophies, one item per project", () => {
  let state = { ...sample(), completedDays: ["2026-12-10", "2026-12-11"] };
  state = L.addProject(state, "Move house", "p1");
  const items = S.toSyncItems(state);
  assert.deepEqual(Object.keys(items).sort(), ["todayTab", "todayTabHistory", "todayTabP:p1", "todayTabTrophies"]);
  assert.equal(items.todayTab.completedDays, undefined);
  assert.deepEqual(S.fromSyncItems(items), state);
  assert.equal(S.fromSyncItems({}), undefined);
});

test("fromSyncItems also reads the old single-item shape", () => {
  const old = { ...sample(), completedDays: ["2026-12-11"] };
  assert.deepEqual(S.fromSyncItems({ todayTab: old }), old);
});

test("the largest possible state fits sync's quotas, per item and in total", async () => {
  const H = await import("../src/hero.js");
  const B = await import("../src/bosses.js");
  let state = L.createState(DAY);
  for (let i = 0; i < L.MAX_TASKS; i++) {
    // Longest text the UI allows, plus an Outlook-length event ID.
    state = L.addTask(state, "x".repeat(120), `id${i}`, { eventId: `outlook:${"A".repeat(200)}${i}` });
  }
  const days = Array.from({ length: 400 }, (_, i) => L.addDays(DAY, -i - 1)).reverse();
  const big = Number.MAX_SAFE_INTEGER;
  const byCategory = Object.fromEntries(L.CATEGORIES.map((c) => [c.id, big]));
  const loot = B.LOOT.map((l) => l.id);
  const look = Object.fromEntries(Object.entries(H.LOOK).map(([k, v]) => [k, v[0]]));
  const titles = H.TITLES.map((t) => t.id);
  const equipped = { head: "gilded-crown", face: "round-glasses", neck: "scarf" };

  // The most projects, each with the most steps and the longest names and texts.
  for (let p = 0; p < B.LIMITS.projects; p++) {
    state = L.addProject(state, "N".repeat(B.LIMITS.nameLength), `proj${p}`.padEnd(16, "x"));
    for (let i = 0; i < B.LIMITS.steps; i++) {
      state = L.addStep(state, `proj${p}`.padEnd(16, "x"), "s".repeat(B.LIMITS.stepLength) + " p1", `step${i}`.padEnd(10, "x"));
    }
  }
  const trophies = Array.from({ length: B.LIMITS.trophies }, () => ({ name: "T".repeat(B.LIMITS.nameLength), bossType: "behemoth", defeatedOn: DAY, hp: big }));
  state = {
    ...state,
    completedDays: days,
    trophies,
    game: { xp: big, byCategory, tasksDone: big, bossesDefeated: big, loot, bankedDate: DAY },
    hero: { name: "W".repeat(H.NAME_MAX), classId: "warrior", look, titles, activeTitle: titles.at(-1), equipped },
  };
  // A pet and a full monster team with the longest names.
  const M = await import("../src/monsters.js");
  const P = await import("../src/pet.js");
  state.pet = { name: "P".repeat(P.NAME_MAX), species: P.SPECIES[0].id, color: P.COLORS[0] };
  const team = Array.from({ length: M.TEAM_MAX - 2 }, (_, i) => ({ id: `c${i}`.padEnd(16, "x"), line: "spark", nickname: "M".repeat(M.NAME_MAX), bosses: big }));
  const eggs = Array.from({ length: 2 }, (_, i) => ({ id: `e${i}`.padEnd(16, "y"), line: "wisp", since: big }));
  state = { ...state, skin: "monster", monsters: { team, active: team[0].id, eggs } };
  // Focus sessions and Todoist links at their longest: every task, step and project linked.
  const tid = (s) => s.padEnd(24, "9");
  state = {
    ...state,
    day: {
      ...state.day,
      tasks: state.day.tasks.map((task, i) => ({ ...task, todoistId: tid(`t${i}`) })),
      focusSessions: Array.from({ length: 12 }, (_, i) => `f${i}`.padEnd(12, "z")),
      todoistSkip: Array.from({ length: 20 }, (_, i) => tid(`k${i}`)),
    },
    projects: state.projects.map((p, n) => ({ ...p, todoistId: tid(`p${n}`), steps: p.steps.map((st, i) => ({ ...st, todoistId: tid(`s${n}_${i}`) })) })),
  };
  assert.equal(L.isValidState(state), true);
  assert.equal(state.projects.length, B.LIMITS.projects);
  assert.ok(state.projects.every((p) => p.steps.length === B.LIMITS.steps));

  let total = 0;
  for (const [key, value] of Object.entries(S.toSyncItems(state))) {
    const size = S.itemSize(key, value);
    total += size;
    assert.ok(size < S.SYNC_QUOTA_BYTES_PER_ITEM, `${key} is ${size} bytes`);
  }
  assert.ok(total < S.SYNC_QUOTA_BYTES / 2, `all items: ${total} bytes`); // leaves room to grow
});

test("projects are stored one item each, and a removed project's item is deleted", async () => {
  let state = L.addProject(L.addProject(sample(), "Launch site", "aaa"), "Taxes", "bbb");
  state = L.addStep(state, "aaa", "Write copy p2", "s1");
  S.save(state);
  await S.flush();
  assert.ok(fake.sync["todayTabP:aaa"] && fake.sync["todayTabP:bbb"]);
  assert.deepEqual(fake.sync.todayTabTrophies, { trophies: [] });
  assert.equal(fake.sync.todayTab.projects, undefined);
  assert.deepEqual(S.fromSyncItems(fake.sync), state);

  S.save(L.removeProject(state, "aaa"));
  await S.flush();
  assert.equal(fake.sync["todayTabP:aaa"], undefined);
  assert.deepEqual(fake.removed, ["todayTabP:aaa"]);
  assert.deepEqual((await S.load()).projects.map((p) => p.id), ["bbb"]);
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

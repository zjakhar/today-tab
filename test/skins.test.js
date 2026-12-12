import { test } from "node:test";
import assert from "node:assert/strict";
import * as P from "../src/pet.js";
import * as M from "../src/monsters.js";
import * as L from "../src/logic.js";

const DAY = "2026-12-12";
const petFields = { name: "Mochi", species: "mossling", color: P.COLORS[0] };

// ---- Pet mode ----

test("the pet grows with the player's level", () => {
  assert.deepEqual([1, 2, 4, 5, 10, 19, 20, 50].map((lv) => P.stageFor(lv).id),
    ["egg", "baby", "baby", "young", "adult", "adult", "elder", "elder"]);
});

test("mood follows recent days, and never gets worse than missing you", () => {
  assert.equal(P.moodFor({ daysSinceTop3: 0, streak: 1 }), "happy");
  assert.equal(P.moodFor({ daysSinceTop3: 1, streak: 4 }), "happy");
  assert.equal(P.moodFor({ daysSinceTop3: 1, streak: 1 }), "content");
  assert.equal(P.moodFor({ daysSinceTop3: null, streak: 0 }), "curious");
  assert.equal(P.moodFor({ daysSinceTop3: 2, streak: 0 }), "sleepy");
  assert.equal(P.moodFor({ daysSinceTop3: 400, streak: 0 }), "sad");
});

test("savePet validates; petStatus reads level and recent days", () => {
  let s = L.savePet(L.createState(DAY), petFields);
  assert.deepEqual(s.pet, petFields);
  assert.equal(L.savePet(s, { ...petFields, name: " " }), s);
  assert.equal(L.savePet(s, { ...petFields, species: "dragon" }), s);
  assert.equal(L.savePet(s, { ...petFields, color: "red" }), s);
  assert.deepEqual(L.petStatus(s), { level: 1, stage: P.stageFor(1), mood: "curious" });
  s = { ...s, completedDays: ["2026-12-07"] };
  assert.equal(L.petStatus(s).mood, "sad");
  assert.equal(L.isValidState(s), true);
});

test("pet mode messages: level up and growing", () => {
  let s = L.setSkin(L.savePet(L.createState(DAY), petFields), "pet");
  s = { ...s, game: { ...s.game, xp: 95 } };
  s = L.addTask(s, "Walk", "t");
  const after = L.toggleTask(s, "t"); // +5 → 100 XP, level 2: the egg hatches
  assert.deepEqual(L.systemMessages(s, after, "t").map((m) => m.text), ["Level Up! You are now Level 2", "Mochi hatched!"]);
});

// ---- Monster mode ----

test("monsters.json: original lines with three names each; three starters", () => {
  assert.equal(M.STARTERS.length, 3);
  const names = M.LINES.flatMap((l) => l.names);
  assert.equal(new Set(names).size, names.length);
  for (const l of M.LINES) assert.equal(l.names.length, 3, l.id);
});

test("pick a starter once; it evolves after 1 and 3 bosses", () => {
  let s = L.startMonsters(L.createState(DAY), "stone", "c1");
  assert.deepEqual(s.monsters, { team: [{ id: "c1", line: "stone", nickname: "", bosses: 0 }], active: "c1", eggs: [] });
  assert.equal(L.startMonsters(s, "spark"), s);
  assert.equal(L.startMonsters(L.createState(DAY), "wisp").monsters, null); // not a starter
  const c = s.monsters.team[0];
  assert.deepEqual([0, 1, 2, 3].map((b) => M.speciesName({ ...c, bosses: b })), ["Pebbit", "Boulderoo", "Boulderoo", "Cragmaw"]);
});

/** Defeat a one-step boss with the given project id. */
function beatBoss(s, id) {
  s = L.addProject(s, `Boss ${id}`, id);
  s = L.addStep(s, id, "Do it", "s");
  return L.settle(L.setStepDone(s, id, "s", true));
}

test("beating bosses credits the active creature and can drop an egg, which hatches after 5 tasks", () => {
  // Find two project ids: one that drops an egg and one that doesn't.
  const ids = Array.from({ length: 40 }, (_, i) => `boss${i}`);
  const dropper = ids.find(M.dropsEgg);
  const dud = ids.find((id) => !M.dropsEgg(id));

  let s = L.setSkin(L.startMonsters(L.createState(DAY), "spark", "c1"), "monster");
  s = beatBoss(s, dud);
  assert.equal(s.monsters.team[0].bosses, 1);
  assert.equal(s.monsters.eggs.length, 0);

  const before = s;
  s = beatBoss(s, dropper);
  assert.equal(s.monsters.eggs.length, 1);
  assert.equal(s.monsters.eggs[0].line, M.eggLine(dropper));
  assert.ok(L.systemMessages(before, s).some((m) => m.text === "Found a creature egg!"));

  for (let i = 0; i < 4; i++) s = L.settle(L.toggleTask(L.addTask(s, `t${i}`, `t${i}`), `t${i}`));
  assert.equal(s.monsters.eggs.length, 1); // 4 tasks: not yet
  const pre = s;
  s = L.settle(L.toggleTask(L.addTask(s, "t4", "t4"), "t4"));
  assert.equal(s.monsters.eggs.length, 0);
  assert.equal(s.monsters.team.length, 2);
  assert.ok(L.systemMessages(pre, s, "t4").some((m) => m.text.startsWith("Egg hatched:")));
  assert.equal(L.isValidState(s), true);
});

test("evolution is announced", () => {
  let s = L.setSkin(L.startMonsters(L.createState(DAY), "sprout", "c1"), "monster");
  const before = s;
  s = beatBoss(s, "abc");
  assert.ok(L.systemMessages(before, s).some((m) => m.text === "Sproutle evolved into Thornback!"));
});

test("switch the active creature and nickname one", () => {
  let s = L.startMonsters(L.createState(DAY), "spark", "c1");
  s = { ...s, monsters: { ...s.monsters, team: [...s.monsters.team, { id: "c2", line: "tide", nickname: "", bosses: 0 }] } };
  s = L.setActiveCreature(s, "c2");
  assert.equal(s.monsters.active, "c2");
  assert.equal(L.setActiveCreature(s, "nope"), s);
  s = L.renameCreature(s, "c2", "  Splash  ");
  assert.equal(M.displayName(s.monsters.team[1]), "Splash");
});

test("a full team gets no more eggs", () => {
  const team = Array.from({ length: M.TEAM_MAX }, (_, i) => ({ id: `c${i}`, line: "stone", nickname: "", bosses: 0 }));
  const m = { team, active: "c0", eggs: [] };
  const id = Array.from({ length: 40 }, (_, i) => `b${i}`).find(M.dropsEgg);
  assert.equal(M.onBossDefeated(m, id, 0).eggs.length, 0);
});

test("isValidState rejects a bad skin, pet or team", () => {
  const good = L.startMonsters(L.savePet(L.createState(DAY), petFields), "spark", "c1");
  assert.equal(L.isValidState(good), true);
  assert.equal(L.isValidState({ ...good, skin: "robot" }), false);
  assert.equal(L.isValidState({ ...good, pet: { ...good.pet, species: "x" } }), false);
  assert.equal(L.isValidState({ ...good, monsters: { ...good.monsters, active: "gone" } }), false);
  assert.equal(L.isValidState({ ...good, monsters: { ...good.monsters, team: [] } }), false);
  assert.equal(L.isValidState({ ...good, monsters: { ...good.monsters, team: [{ id: "c1", line: "pikachu", nickname: "", bosses: 0 }] } }), false);
});

test("switching skins keeps everything", () => {
  let s = L.saveHero(L.createState(DAY), { name: "Ash", classId: "bard", look: { skin: "#d19f7a", hair: "bun", hairColor: "#2b2220" } });
  assert.equal(s.skin, "hero");
  s = L.savePet(L.setSkin(s, "pet"), petFields);
  s = L.setSkin(s, "hero");
  assert.equal(s.hero.name, "Ash");
  assert.equal(s.pet.name, "Mochi");
  assert.equal(L.setSkin(s, "hero"), s);
  assert.equal(L.setSkin(s, "nope"), s);
});

test("v5 data migrates to v6: hero players stay in Hero mode", () => {
  const v5 = {
    version: 5, day: { date: DAY, tasks: [] }, completedDays: [], projects: [], trophies: [],
    game: { xp: 0, byCategory: {}, tasksDone: 0, bossesDefeated: 0, loot: [], bankedDate: null }, hero: null,
  };
  const v6 = L.migrate(v5, DAY);
  assert.deepEqual([v6.version, v6.skin, v6.pet, v6.monsters], [L.STATE_VERSION, "plain", null, null]);
});

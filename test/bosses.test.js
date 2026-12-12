import { test } from "node:test";
import assert from "node:assert/strict";
import * as B from "../src/bosses.js";
import * as L from "../src/logic.js";

const DAY = "2026-12-12";

/** A state with one project "p" and steps s0..sN (priorities as given). */
function withProject(priorities = [1, 2], { category = null, date = DAY } = {}) {
  let s = L.addProject(L.createState(date), `Launch site${category ? ` #${category}` : ""}`, "p");
  priorities.forEach((pr, i) => (s = L.addStep(s, "p", `Step ${i} p${pr}`, `s${i}`)));
  return s;
}

test("bosses.json is consistent", () => {
  const ids = (list) => list.map((x) => x.id);
  assert.equal(new Set(ids(B.BOSS_TYPES)).size, B.BOSS_TYPES.length);
  assert.equal(new Set(ids(B.LOOT)).size, B.LOOT.length);
  for (const item of B.LOOT) assert.ok(B.SLOTS.includes(item.slot), item.id);
  assert.ok(B.ENCOUNTERS.length > 0);
});

test("HP is the total damage of the steps; finished steps take theirs off", () => {
  const p = { steps: [{ priority: 1, done: true }, { priority: 2, done: false }, { priority: 4, done: false }] };
  assert.deepEqual(B.bossHp(p), { max: 55, current: 25 });
  assert.equal(B.isDefeated(p), false);
  assert.equal(B.isDefeated({ steps: [] }), false); // a new project isn't beaten yet
});

test("picks are stable: same id, same boss type, encounter and loot", () => {
  assert.equal(B.bossTypeFor("abc"), B.bossTypeFor("abc"));
  assert.equal(B.encounterFor("t1"), B.encounterFor("t1"));
  assert.ok(B.ENCOUNTERS.includes(B.encounterFor("t1")));
  const all = B.LOOT.map((l) => l.id);
  assert.equal(B.lootFor("p", all), null);
  assert.ok(!["gilded-crown"].includes(B.lootFor("p", ["gilded-crown"])));
});

test("rage: a boss untouched for 3 days is restless", () => {
  const p = { touchedOn: "2026-12-09" };
  assert.equal(B.isRaging(p, "2026-12-11"), false);
  assert.equal(B.isRaging(p, DAY), true);
});

test("addProject: #category, limits, and a stable boss type", () => {
  const s = withProject([], { category: "planning" });
  assert.deepEqual(s.projects[0], {
    id: "p", name: "Launch site", bossType: B.bossTypeFor("p"), category: "planning",
    createdOn: DAY, touchedOn: DAY, steps: [],
  });
  let full = L.createState(DAY);
  for (let i = 0; i < B.LIMITS.projects + 2; i++) full = L.addProject(full, `P${i}`, `p${i}`);
  assert.equal(full.projects.length, B.LIMITS.projects);
  assert.equal(L.addProject(L.createState(DAY), "  ", "x").projects.length, 0);
  assert.equal(L.addProject(L.createState(DAY), "Phase p1 rollout", "x").projects[0].name, "Phase p1 rollout");
  assert.equal(L.addProject(L.createState(DAY), "Bad id", "Not-Valid").projects.length, 0);
});

test("steps: p1–p3 sets damage, and steps are capped", () => {
  let s = withProject([1, 3]);
  assert.deepEqual(s.projects[0].steps.map((st) => [st.text, st.priority]), [["Step 0", 1], ["Step 1", 3]]);
  for (let i = 0; i < 40; i++) s = L.addStep(s, "p", `x${i}`, `x${i}`);
  assert.equal(s.projects[0].steps.length, B.LIMITS.steps);
});

test("checking steps deals damage; the last one defeats the boss and pays out", () => {
  let s = withProject([1, 2], { category: "learning" });
  s = L.setStepDone(s, "p", "s0", true);
  assert.deepEqual(B.bossHp(s.projects[0]), { max: 50, current: 20 });

  const before = s;
  s = L.setStepDone(s, "p", "s1", true);
  assert.equal(s.projects.length, 0);
  assert.deepEqual(s.trophies, [{ name: "Launch site", bossType: B.bossTypeFor("p"), defeatedOn: DAY, hp: 50 }]);
  assert.equal(s.game.xp, 50 + 50); // base + 1 per HP
  assert.equal(s.game.byCategory.learning, 100);
  assert.equal(s.game.bossesDefeated, 1);
  assert.equal(s.game.loot.length, 1);
  assert.equal(L.isValidState(s), true);

  const events = L.bossEvents(before, s);
  assert.deepEqual(events.map((e) => e.type), ["defeat", "loot"]);
  assert.equal(events[0].xp, 100);
});

test("bossEvents reports damage on a hit", () => {
  const s = withProject([1, 2]);
  const hit = L.bossEvents(s, L.setStepDone(s, "p", "s1", true));
  assert.equal(hit.length, 1);
  assert.equal(hit[0].type, "hit");
  assert.equal(hit[0].damage, 20);
  assert.deepEqual(hit[0].hp, { max: 50, current: 30 });
});

test("a step put on today's list stays linked: checking the task hits the boss", () => {
  let s = withProject([2, 3], { category: "fitness" });
  s = L.addStepToToday(s, "p", "s0", "t1");
  assert.deepEqual(s.day.tasks[0], { id: "t1", text: "Step 0", done: false, priority: 2, category: "fitness", stepRef: "p:s0" });
  assert.equal(L.addStepToToday(s, "p", "s0", "t2"), s); // only once
  assert.equal(L.hasStepTask(s, "p", "s0"), true);

  s = L.toggleTask(s, "t1");
  assert.equal(s.projects[0].steps[0].done, true);
  assert.equal(L.todayXp(s).tasks, 20); // task XP too
  s = L.toggleTask(s, "t1");
  assert.equal(s.projects[0].steps[0].done, false);

  // Checking the step on the project page checks the task too.
  s = L.setStepDone(s, "p", "s0", true);
  assert.equal(s.day.tasks[0].done, true);
});

test("defeating a boss through today's list unlinks its tasks; unchecking later changes nothing", () => {
  let s = withProject([4]);
  s = L.addStepToToday(s, "p", "s0", "t1");
  s = L.toggleTask(s, "t1");
  assert.equal(s.projects.length, 0);
  assert.equal(s.day.tasks[0].stepRef, undefined);
  const xpAfter = s.game.xp;
  s = L.toggleTask(s, "t1");
  assert.equal(s.game.xp, xpAfter);
  assert.equal(s.game.bossesDefeated, 1);
});

test("linked tasks carry over to the next day still linked", () => {
  let s = L.addStepToToday(withProject([1, 2], { date: "2026-12-11" }), "p", "s0", "t1");
  s = L.startDay(s, DAY);
  assert.equal(s.day.tasks[0].stepRef, "p:s0");
});

test("removing a project or step leaves today's tasks as plain tasks", () => {
  let s = L.addStepToToday(withProject([1, 2]), "p", "s0", "t1");
  assert.equal(L.removeProject(s, "p").day.tasks[0].stepRef, undefined);
  const r = L.removeStep(s, "p", "s0");
  assert.equal(r.day.tasks[0].stepRef, undefined);
  assert.equal(r.projects[0].steps.length, 1);
});

test("removing the last open step defeats the boss if the rest are done", () => {
  let s = L.setStepDone(withProject([1, 2]), "p", "s0", true);
  s = L.removeStep(s, "p", "s1");
  assert.equal(s.trophies.length, 1);
});

test("loot: one new item per boss, equip only what you own, in its slot", () => {
  let s = L.saveHero(L.createState(DAY), { name: "Ash", classId: "bard", look: { skin: "#d19f7a", hair: "bun", hairColor: "#2b2220" } });
  s = { ...s, game: { ...s.game, loot: ["gilded-crown", "monocle"] } };
  s = L.equipItem(s, "head", "gilded-crown");
  assert.deepEqual(s.hero.equipped, { head: "gilded-crown" });
  assert.equal(L.equipItem(s, "face", "gilded-crown"), s); // wrong slot
  assert.equal(L.equipItem(s, "neck", "scarf"), s); // not owned
  assert.equal(L.equipItem(s, "head", null).hero.equipped.head, undefined);
  assert.equal(L.isValidState(s), true);
  assert.equal(L.isValidState({ ...s, game: { ...s.game, loot: [] } }), false); // wearing unowned loot
});

test("boss titles unlock from bosses defeated", () => {
  let s = L.saveHero(withProject([4]), { name: "Ash", classId: "bard", look: { skin: "#d19f7a", hair: "bun", hairColor: "#2b2220" } });
  s = L.unlockTitles(L.setStepDone(s, "p", "s0", true));
  assert.ok(s.hero.titles.includes("giant-slayer"));
});

test("isValidState rejects bad projects and trophies", () => {
  const good = withProject([1]);
  const proj = (changes) => L.isValidState({ ...good, projects: [{ ...good.projects[0], ...changes }] });
  assert.equal(L.isValidState(good), true);
  assert.equal(proj({ id: "../x" }), false);
  assert.equal(proj({ name: "" }), false);
  assert.equal(proj({ bossType: "dragon" }), false);
  assert.equal(proj({ steps: [{ id: "a", text: "x", done: "no", priority: 1 }] }), false);
  assert.equal(proj({ touchedOn: "soon" }), false);
  assert.equal(L.isValidState({ ...good, trophies: [{ name: "x", bossType: "golem", defeatedOn: DAY, hp: -1 }] }), false);
  assert.equal(L.isValidState({ ...good, projects: undefined }), false);
});

test("v4 data migrates to v5: no projects, trophies or loot yet", () => {
  const v4 = {
    version: 4, day: { date: DAY, tasks: [] }, completedDays: [],
    game: { xp: 10, byCategory: {}, tasksDone: 1, bankedDate: null },
    hero: { name: "Ash", classId: "bard", look: { skin: "#d19f7a", hair: "bun", hairColor: "#2b2220" }, titles: ["first-step"], activeTitle: null },
  };
  const v5 = L.migrate(v4, DAY);
  assert.equal(v5.version, L.STATE_VERSION);
  assert.equal(v5.skin, "hero"); // had a hero
  assert.deepEqual([v5.projects, v5.trophies, v5.game.loot, v5.game.bossesDefeated, v5.hero.equipped], [[], [], [], 0, {}]);
  assert.deepEqual(v5.hero.titles, ["first-step"]);
});

const LOOK = { skin: "#d19f7a", hair: "bun", hairColor: "#2b2220" };

test("systemMessages: a plain task is an encounter; a linked step hits its boss", () => {
  let s = L.saveHero(withProject([2, 3]), { name: "Ash", classId: "bard", look: LOOK });
  s = L.addTask(s, "Email Sam", "plain");
  s = L.addStepToToday(s, "p", "s0", "linked");

  const a = L.unlockTitles(L.toggleTask(s, "plain")); // as the page does
  assert.deepEqual(L.systemMessages(s, a, "plain").map((m) => m.text), [
    `${B.encounterFor("plain")} defeated`, "+5 XP", "Title unlocked: First Step",
  ]);

  const b = L.toggleTask(s, "linked");
  assert.deepEqual(L.systemMessages(s, b, "linked").map((m) => m.text).slice(0, 2), [
    "Launch site takes 20 damage · HP 10/30", "+20 XP",
  ]);
});

test("systemMessages speak the skin's language: plain projects, bosses with loot, adventures, battles", () => {
  const s = L.setStepDone(withProject([1, 4]), "p", "s0", true);
  const finish = (state) => L.systemMessages(state, L.setStepDone(state, "p", "s1", true)).map((m) => m.text);
  assert.deepEqual(finish(s), ["Project complete: Launch site · +85 XP"]); // plain: no loot message
  const item = B.lootInfo(L.setStepDone(s, "p", "s1", true).game.loot[0]);
  assert.deepEqual(finish(L.setSkin(s, "hero")), ["Boss defeated: Launch site · +85 XP", `Loot: ${item.name}`]);
  assert.deepEqual(finish(L.setSkin(s, "pet")), ["Adventure complete: Launch site · +85 XP"]);
  assert.deepEqual(finish(L.setSkin(s, "monster")), ["Battle won: Launch site · +85 XP"]);

  const fresh = withProject([1, 4]);
  const hit = L.setStepDone(fresh, "p", "s0", true);
  assert.deepEqual(L.systemMessages(fresh, hit).map((m) => m.text), ["Launch site: 1 of 2 steps done"]);
  assert.deepEqual(L.systemMessages(L.setSkin(fresh, "hero"), L.setSkin(hit, "hero")).map((m) => m.text), ["Launch site takes 30 damage · HP 5/35"]);
  assert.deepEqual(L.systemMessages(s, s), []);
});

// Monster mode (v4): collect and raise a team of original creatures. A creature evolves as it helps
// defeat bosses (it's the active one when a boss falls); a defeated boss can drop an egg, and an
// egg hatches after you finish a few more tasks. Pure; content is src/data/monsters.json.

import DATA from "./data/monsters.json" with { type: "json" };
import { hash } from "./bosses.js";

export const LINES = DATA.lines;
export const TEAM_MAX = DATA.teamMax;
export const EGG_TASKS = DATA.eggTasks;
export const STARTERS = LINES.filter((l) => l.starter);
const NAME_MAX = 20;

export const lineInfo = (id) => LINES.find((l) => l.id === id);

/** Evolution stage 0–2 from bosses defeated while this creature was active. */
export function stageOf(creature) {
  return DATA.evolveAtBosses.filter((n) => creature.bosses >= n).length;
}

/** The creature's species name at its stage, or its nickname if it has one. */
export const speciesName = (creature) => lineInfo(creature.line).names[stageOf(creature)];
export const displayName = (creature) => creature.nickname || speciesName(creature);

export function createTeam(starterLine, id) {
  if (!STARTERS.some((l) => l.id === starterLine)) return null;
  return { team: [{ id, line: starterLine, nickname: "", bosses: 0 }], active: id, eggs: [] };
}

/** Does this boss drop an egg? Stable for a given boss, about every other boss. */
export const dropsEgg = (projectId) => hash(`egg:${projectId}`) % 2 === 0;

/** Which line an egg from this boss hatches into: any line, picked by project id. */
export const eggLine = (projectId) => LINES[hash(`line:${projectId}`) % LINES.length].id;

/** A boss fell: the active creature gets credit; maybe an egg, if there's room. */
export function onBossDefeated(monsters, projectId, tasksDone) {
  if (!monsters) return monsters;
  const team = monsters.team.map((c) => (c.id === monsters.active ? { ...c, bosses: c.bosses + 1 } : c));
  const room = monsters.team.length + monsters.eggs.length < TEAM_MAX;
  const id = `e${projectId}`.slice(0, 15);
  const taken = [...monsters.team, ...monsters.eggs].some((x) => x.id.slice(1) === id.slice(1));
  const eggs = room && !taken && dropsEgg(projectId)
    ? [...monsters.eggs, { id, line: eggLine(projectId), since: tasksDone }]
    : monsters.eggs;
  return { ...monsters, team, eggs };
}

/** Eggs hatch once EGG_TASKS more tasks are finished after they were found. */
export function hatchEggs(monsters, tasksDone) {
  if (!monsters?.eggs.length) return monsters;
  const ready = monsters.eggs.filter((e) => tasksDone - e.since >= EGG_TASKS);
  if (!ready.length) return monsters;
  return {
    ...monsters,
    eggs: monsters.eggs.filter((e) => !ready.includes(e)),
    team: [...monsters.team, ...ready.map((e) => ({ id: e.id.replace(/^e/, "c"), line: e.line, nickname: "", bosses: 0 }))],
  };
}

export function isValidMonsters(m) {
  if (m === null || typeof m !== "object") return false;
  const okId = (id) => typeof id === "string" && /^[a-z0-9]{1,16}$/.test(id);
  const okCreature = (c) =>
    c !== null && typeof c === "object" && okId(c.id) && Boolean(lineInfo(c.line)) &&
    typeof c.nickname === "string" && c.nickname.length <= NAME_MAX &&
    Number.isSafeInteger(c.bosses) && c.bosses >= 0;
  const okEgg = (e) =>
    e !== null && typeof e === "object" && okId(e.id) && Boolean(lineInfo(e.line)) &&
    Number.isSafeInteger(e.since) && e.since >= 0;
  if (!Array.isArray(m.team) || !Array.isArray(m.eggs)) return false;
  if (m.team.length < 1 || m.team.length + m.eggs.length > TEAM_MAX) return false;
  if (!m.team.every(okCreature) || !m.eggs.every(okEgg)) return false;
  const ids = [...m.team, ...m.eggs].map((x) => x.id);
  if (new Set(ids).size !== ids.length) return false;
  return m.team.some((c) => c.id === m.active);
}

export { NAME_MAX };

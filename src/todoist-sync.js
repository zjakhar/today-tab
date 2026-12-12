// Runs Todoist sync for a page: pulls today's list (and imported projects), and pushes local
// check-offs. The rules for merging are in logic.js; the HTTP calls in todoist-api.js.

import * as logic from "./logic.js";
import * as api from "./todoist-api.js";

/**
 * @param {{ getState: () => object, apply: (state: object) => void, onError?: (e: Error) => void }} page
 *   apply() saves a state that came FROM Todoist: it must not be pushed back.
 */
export function createTodoistSync(page) {
  let running = null;
  let lastRun = 0;

  async function push(changes, token) {
    for (const { id, done } of changes) {
      try {
        await (done ? api.closeTask(token, id) : api.reopenTask(token, id));
      } catch (e) {
        if (e.status !== 404) page.onError?.(e); // gone already: nothing to update. Others retry next sync
      }
    }
  }

  async function run() {
    const token = await api.getToken();
    if (!token) return;
    // Today's list.
    const remote = await api.todayTasks(token);
    const merged = logic.mergeTodoistToday(page.getState(), remote);
    page.apply(merged.state);
    const results = {};
    for (const id of merged.missing) results[id] = await api.taskStatus(token, id);
    if (merged.missing.length) page.apply(logic.resolveTodoistMissing(page.getState(), results));
    await push(merged.close.map((id) => ({ id, done: true })), token);

    // Imported projects: steps done in Todoist hit the boss here.
    for (const project of page.getState().projects.filter((p) => p.todoistId)) {
      const tasks = await api.projectTasks(token, project.todoistId);
      const r = logic.mergeTodoistProject(page.getState(), project.id, tasks.map((t) => t.id));
      page.apply(r.state);
      await push(r.close.map((id) => ({ id, done: true })), token);
    }
  }

  return {
    /** Pull from Todoist now, unless a sync ran in the last `minGapMs`. */
    async sync({ minGapMs = 0 } = {}) {
      if (running) return running;
      if (Date.now() - lastRun < minGapMs) return;
      lastRun = Date.now();
      running = run().catch((e) => page.onError?.(e)).finally(() => (running = null));
      return running;
    },
    /** After a local change: close/reopen what flipped. */
    async pushChanges(before, after) {
      const changes = logic.todoistChanges(before, after);
      if (!changes.length) return;
      const token = await api.getToken();
      if (token) await push(changes, token);
    },
  };
}

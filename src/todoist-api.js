// Todoist API v1 (https://developer.todoist.com/api/v1/) with a personal API token.
// The token is pasted on the Settings page and kept in chrome.storage.local only: it never goes
// to sync storage, and is sent only to api.todoist.com. Todoist answers with CORS headers for any
// origin, so the extension needs no host permission.

const BASE = "https://api.todoist.com/api/v1";
export const TOKEN_KEY = "todoistToken";
const TODAY_FILTER = "today | overdue";
const MAX_PAGES = 5; // 200 per page: far more than a day's list or a project's steps can hold

const local = () => globalThis.chrome?.storage?.local;

export async function getToken() {
  const store = local();
  if (!store) return null;
  const { [TOKEN_KEY]: token } = await store.get(TOKEN_KEY);
  return typeof token === "string" && token ? token : null;
}

export const setToken = (token) => local().set({ [TOKEN_KEY]: token });
export const clearToken = () => local().remove(TOKEN_KEY);

export class TodoistError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function request(token, path, { method = "GET" } = {}) {
  let res;
  try {
    res = await fetch(BASE + path, { method, headers: { Authorization: `Bearer ${token}` } });
  } catch {
    throw new TodoistError(0, "Couldn't reach Todoist. Check your connection.");
  }
  if (res.status === 401 || res.status === 403) throw new TodoistError(res.status, "Todoist didn't accept the token. Paste a new one in Settings.");
  if (!res.ok) throw new TodoistError(res.status, `Todoist answered ${res.status}.`);
  return res.status === 204 ? null : res.json();
}

/** Follow next_cursor through a paginated list. */
async function all(token, path) {
  const out = [];
  let cursor = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const sep = path.includes("?") ? "&" : "?";
    const body = await request(token, `${path}${sep}limit=200${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    if (!body || !Array.isArray(body.results)) break;
    out.push(...body.results);
    cursor = body.next_cursor;
    if (!cursor) break;
  }
  return out;
}

const task = (t) => ({ id: String(t.id), content: String(t.content ?? ""), priority: t.priority, parentId: t.parent_id ?? null });

/** Check a token works (used when it's pasted). */
export const verify = (token) => request(token, "/projects?limit=1");

/** Open tasks due today or overdue. */
export async function todayTasks(token) {
  const list = await all(token, `/tasks/filter?query=${encodeURIComponent(TODAY_FILTER)}`);
  return list.filter((t) => !t.checked).map(task);
}

/**
 * Whether a task that left today's list was completed or just moved. Todoist only returns active
 * tasks here: a 404 means it's completed (or deleted), which both count as done for us.
 */
export async function taskStatus(token, id) {
  try {
    const t = await request(token, `/tasks/${encodeURIComponent(id)}`);
    return t?.checked ? "done" : "moved";
  } catch (e) {
    if (e.status === 404) return "done";
    throw e;
  }
}

export const closeTask = (token, id) => request(token, `/tasks/${encodeURIComponent(id)}/close`, { method: "POST" });
export const reopenTask = (token, id) => request(token, `/tasks/${encodeURIComponent(id)}/reopen`, { method: "POST" });

/** Projects that aren't archived: [{ id, name }]. */
export async function projects(token) {
  const list = await all(token, "/projects");
  return list.filter((p) => !p.is_archived && !p.inbox_project).map((p) => ({ id: String(p.id), name: String(p.name ?? "") }));
}

/** A project's open tasks, top-level first (they're the steps; subtasks follow). */
export async function projectTasks(token, projectId) {
  const list = await all(token, `/tasks?project_id=${encodeURIComponent(projectId)}`);
  const tasks = list.filter((t) => !t.checked).map(task);
  return [...tasks.filter((t) => !t.parentId), ...tasks.filter((t) => t.parentId)];
}

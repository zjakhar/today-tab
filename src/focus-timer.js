// The focus timer row on the new tab. Starting a session saves it in chrome.storage.local and sets
// a chrome.alarms alarm; the background service worker finishes it (see src/focus.js for the flow).
// This page only shows the countdown, and stops a session early if asked.

import FOCUS from "./data/focus.json" with { type: "json" };
import * as focus from "./focus.js";

const local = globalThis.chrome?.storage?.local;

/**
 * @param {HTMLElement} root  the #focus section
 * @param {{ tasks: () => {id:string,text:string,done:boolean}[], sessionsToday: () => number,
 *           onDone: (done: object[]) => void }} hooks
 *   onDone gets this computer's list of finished sessions whenever it changes; the page credits them.
 */
export async function initFocusTimer(root, hooks) {
  if (!local || !globalThis.chrome?.alarms) return; // not running as the extension
  const els = {
    idle: root.querySelector(".focus-idle"),
    running: root.querySelector(".focus-running"),
    task: root.querySelector("#focus-task"),
    minutes: root.querySelector("#focus-minutes"),
    start: root.querySelector("#focus-start"),
    stop: root.querySelector("#focus-stop"),
    label: root.querySelector("#focus-label"),
    clock: root.querySelector("#focus-clock"),
    count: root.querySelector("#focus-count"),
  };
  let session = null;
  let ticker = null;

  els.minutes.replaceChildren(
    ...FOCUS.minutes.map((m) => new Option(`${m} min`, String(m), false, m === FOCUS.defaultMinutes))
  );

  function fillTasks() {
    const chosen = els.task.value;
    const open = hooks.tasks().filter((t) => !t.done && t.text.trim());
    els.task.replaceChildren(new Option("Any task", ""), ...open.map((t) => new Option(t.text, t.id)));
    if (open.some((t) => t.id === chosen)) els.task.value = chosen;
  }

  function show() {
    const live = session && focus.remaining(session, Date.now()) > 0;
    root.classList.toggle("is-running", Boolean(live));
    els.idle.hidden = Boolean(live);
    els.running.hidden = !live;
    const n = hooks.sessionsToday();
    const bonus = Math.min(n, FOCUS.maxSessionsPerDay) * FOCUS.bonusXp;
    els.count.textContent = n ? `${n} today · +${bonus} XP` : `+${FOCUS.bonusXp} XP a session`;
    clearInterval(ticker);
    if (!live) return fillTasks();
    els.label.textContent = session.text ? `Focusing on ${session.text}` : "Focusing";
    const tick = () => {
      const left = focus.remaining(session, Date.now());
      els.clock.textContent = focus.formatClock(left);
      els.clock.setAttribute("aria-label", `${Math.ceil(left / 60000)} minutes left`);
      // The alarm finishes the session; until the worker has done that, show 0:00.
    };
    tick();
    ticker = setInterval(tick, 1000);
  }

  els.start.addEventListener("click", async () => {
    const task = hooks.tasks().find((t) => t.id === els.task.value);
    const id = Math.random().toString(36).slice(2, 10);
    session = focus.startSession({ id, taskId: task?.id ?? null, text: task?.text ?? "", minutes: Number(els.minutes.value), now: Date.now() });
    await local.set({ [focus.LOCAL_KEY]: session });
    await chrome.alarms.create(focus.ALARM, { when: session.endsAt });
    show();
    els.stop.focus();
  });

  els.stop.addEventListener("click", async () => {
    session = null;
    await chrome.alarms.clear(focus.ALARM);
    await local.set({ [focus.LOCAL_KEY]: null });
    show();
    els.start.focus();
  });

  // Other tabs (and the service worker) change the timer too: follow them.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local") return;
    if (focus.LOCAL_KEY in changes) {
      const next = changes[focus.LOCAL_KEY].newValue;
      session = focus.isValidSession(next) ? next : null;
      show();
    }
    if (focus.DONE_KEY in changes) hooks.onDone(changes[focus.DONE_KEY].newValue ?? []);
  });

  const stored = await local.get([focus.LOCAL_KEY, focus.DONE_KEY]);
  session = focus.isValidSession(stored[focus.LOCAL_KEY]) ? stored[focus.LOCAL_KEY] : null;
  // A session whose alarm was lost (Chrome closed past its end) still finishes, here.
  if (session && focus.remaining(session, Date.now()) === 0) {
    const done = focus.finishSession(stored[focus.DONE_KEY], session);
    session = null;
    await local.set({ [focus.LOCAL_KEY]: null, [focus.DONE_KEY]: done });
  } else if (stored[focus.DONE_KEY]) {
    hooks.onDone(stored[focus.DONE_KEY]);
  }
  root.hidden = false;
  show();
  return { refresh: show };
}

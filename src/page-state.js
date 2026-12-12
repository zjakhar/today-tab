// Shared start-up for the extra pages (character sheet, projects): load and migrate the state,
// roll the day over, save batched changes, follow changes from other tabs and computers, and go
// read-only if sync holds data from a newer version. The new tab page has its own copy of this
// in newtab.js, with drag-and-drop and calendar concerns on top.

import * as logic from "./logic.js";
import * as storage from "./storage.js";

/**
 * render(): redraw from page.state. isBusy(): true while the user is mid-edit, so a change from
 * another tab doesn't redraw under them. onReadOnly(): hide the page's content (the notice shows).
 * onCommit(before, after): after each change made on this page (e.g. to tell Todoist).
 */
export function startPage({ render, isBusy = () => false, onReadOnly = () => {}, onCommit = () => {} }) {
  const page = {
    state: null,
    readOnly: false,
    /** fromTodoist: the change came from Todoist, so onCommit doesn't push it back there. */
    async commit(next, { fromTodoist = false } = {}) {
      if (page.readOnly || next === page.state) return;
      const before = page.state;
      page.state = logic.settle(next);
      render();
      if (before && !fromTodoist) onCommit(before, page.state);
      await storage.save(page.state);
    },
  };

  function enterReadOnly() {
    page.readOnly = true;
    storage.lock();
    document.getElementById("update-notice").hidden = false;
    onReadOnly();
  }

  page.ready = (async () => {
    storage.onNewerVersion(enterReadOnly);
    const stored = await storage.load();
    if (logic.isNewerVersion(stored)) return enterReadOnly();
    const today = logic.startDay(logic.migrate(stored), logic.dateKey());
    page.commit(today); // the first commit always saves (state starts null), so migrations persist

    storage.onExternalChange((incoming) => {
      if (page.readOnly) return;
      if (logic.isNewerVersion(incoming)) return enterReadOnly();
      page.state = logic.migrate(incoming);
      if (!isBusy()) render();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) storage.flush();
      else if (!page.readOnly) page.commit(logic.startDay(page.state, logic.dateKey()));
    });
    window.addEventListener("pagehide", () => storage.flush());
  })();
  return page;
}

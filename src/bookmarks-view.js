// Bookmarks on the new tab: the row at the top (the bookmarks bar, folders opening in place), the
// panel with search and every folder, and the first-visit card that asks before any of it shows.
// Bookmarks are read from Chrome on each load and only held in memory: never saved, synced or sent.

import * as access from "./bookmarks-access.js";
import { onBookmarksChoiceChange } from "./storage.js";
import {
  readTree, search, highlight, fitCount, letterFor, pathLabel, isPlainLink,
} from "./bookmarks.js";

const MAX_RESULTS = 50; // more than this, and another word in the search is quicker than scrolling
const EVENTS = ["onCreated", "onRemoved", "onChanged", "onMoved", "onChildrenReordered", "onImportEnded"];

let nav;
let model = null; // from readTree(), or null while the row is off
let panel = null; // the open panel, if any
let menu = null; // { button, box } while a folder or "+N" menu is open
let listening = false;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick) {
  const node = el("button", className, text);
  node.type = "button";
  node.addEventListener("click", onClick);
  return node;
}

const NS = "http://www.w3.org/2000/svg";
const SHAPES = {
  folder: "M1.5 4A1.5 1.5 0 0 1 3 2.5h3l1.6 1.8H13A1.5 1.5 0 0 1 14.5 5.8V12A1.5 1.5 0 0 1 13 13.5H3A1.5 1.5 0 0 1 1.5 12Z",
  search: "M11.5 7A4.5 4.5 0 1 1 2.5 7a4.5 4.5 0 0 1 9 0ZM10.5 10.5 14 14",
};

function icon(name) {
  const svg = document.createElementNS(NS, "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("class", "bm-icon");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS(NS, "path");
  path.setAttribute("d", SHAPES[name]);
  svg.append(path);
  return svg;
}

/** The site's icon, from Chrome. The first letter of the name stands in if there isn't one. */
function favicon(item) {
  const img = el("img", "bm-favicon");
  img.alt = "";
  img.loading = "lazy";
  img.draggable = false;
  const src = new URL(chrome.runtime.getURL("/_favicon/"));
  src.searchParams.set("pageUrl", item.url);
  src.searchParams.set("size", "32");
  img.addEventListener("error", () => {
    const letter = el("span", "bm-favicon bm-letter", letterFor(item.title));
    letter.setAttribute("aria-hidden", "true");
    img.replaceWith(letter);
  }, { once: true });
  img.src = src.href;
  return img;
}

// ---- Opening a bookmark ----

/** For links a plain <a> can't follow from here (chrome://, file://), and for Enter in the search box. */
function openWithTabs(url, newTab) {
  const done = newTab ? chrome.tabs.create({ url, active: false }) : chrome.tabs.update({ url });
  done.catch((err) => console.warn("[Daily Safar] Couldn't open the bookmark:", err));
}

/** A real link, so Ctrl or ⌘ click, middle click and "Open in new tab" all work as they do in Chrome. */
function bookmarkLink(item, className) {
  const a = el("a", className);
  a.href = item.url;
  a.title = item.title;
  if (!isPlainLink(item.url)) {
    const open = (e) => {
      if (e.button > 1) return;
      e.preventDefault();
      openWithTabs(item.url, e.button === 1 || e.ctrlKey || e.metaKey);
    };
    a.addEventListener("click", open);
    a.addEventListener("auxclick", open);
  }
  return a;
}

// ---- Folder menus in the row ----

function closeMenu({ refocus = false } = {}) {
  if (!menu) return;
  const { button: opener, box } = menu;
  menu = null;
  box.remove();
  opener.setAttribute("aria-expanded", "false");
  if (refocus) opener.focus();
}

/** Fill the menu with a folder's items. A folder inside it opens in the same box, with a way back. */
function fillMenu(box, trail) {
  const { title, children } = trail.at(-1);
  const rows = children.map((item) => {
    if (!item.children) {
      const a = bookmarkLink(item, "bm-menu-item");
      a.append(favicon(item), el("span", "bm-name", item.title));
      return a;
    }
    const open = button("bm-menu-item", undefined, () => fillMenu(box, [...trail, item]));
    const arrow = el("span", "bm-arrow", "›");
    arrow.setAttribute("aria-hidden", "true");
    open.append(icon("folder"), el("span", "bm-name", item.title), arrow);
    return open;
  });
  if (trail.length > 1) {
    const back = button("bm-menu-item bm-back", `‹ ${title}`, () => fillMenu(box, trail.slice(0, -1)));
    back.setAttribute("aria-label", `Back from ${title}`);
    rows.unshift(back);
  }
  if (children.length === 0) rows.push(el("p", "bm-empty", "This folder is empty."));
  box.replaceChildren(...rows);
  box.scrollTop = 0;
  box.querySelector("a, button")?.focus();
}

function toggleMenu(opener, folder) {
  const wasOpen = menu?.button === opener;
  closeMenu();
  if (wasOpen) return;
  const box = el("div", "bm-menu");
  box.setAttribute("role", "group");
  box.setAttribute("aria-label", folder.title);
  box.addEventListener("keydown", (e) => moveFocus(e, box));
  opener.after(box);
  opener.setAttribute("aria-expanded", "true");
  menu = { button: opener, box };
  fillMenu(box, [folder]);
  // Keep it inside the window: slide it left if it would stick out on the right.
  const over = box.getBoundingClientRect().right - (document.documentElement.clientWidth - 8);
  if (over > 0) box.style.left = `${-over}px`;
}

/** ↑ and ↓ move between the links and folders of a menu or the panel's list. */
function moveFocus(e, box) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  const items = [...box.querySelectorAll("a, button, summary")].filter((node) => node.checkVisibility());
  const next = items[items.indexOf(document.activeElement) + (e.key === "ArrowDown" ? 1 : -1)];
  if (!next) return;
  e.preventDefault();
  next.focus();
}

// ---- The row ----

function rowItem(item) {
  const slot = el("div", "bm-slot");
  if (item.children) {
    const open = button("bm-item bm-folder", undefined, () => toggleMenu(open, item));
    open.title = item.title;
    open.setAttribute("aria-expanded", "false");
    open.append(icon("folder"), el("span", "bm-name", item.title));
    slot.append(open);
  } else {
    const a = bookmarkLink(item, "bm-item");
    a.setAttribute("aria-label", item.title); // small windows show only the icon
    a.append(favicon(item), el("span", "bm-name", item.title));
    slot.append(a);
  }
  return slot;
}

function renderRow() {
  closeMenu();
  nav.className = "bookmarks";
  nav.hidden = model.total === 0;
  if (nav.hidden) return nav.replaceChildren();

  const strip = el("div", "bm-strip");
  strip.append(...model.bar.map(rowItem));

  const more = el("div", "bm-slot bm-more");
  const moreButton = button("bm-item", "", () => {
    toggleMenu(moreButton, { title: "More from the bookmarks bar", children: model.bar.slice(shownCount()) });
  });
  moreButton.setAttribute("aria-expanded", "false");
  more.append(moreButton);
  strip.append(more);

  const all = button("bm-item bm-all", undefined, () => (panel ? closePanel() : openPanel()));
  all.setAttribute("aria-label", "All bookmarks");
  all.append(icon("search"), el("span", "bm-name", "All bookmarks"));
  nav.replaceChildren(strip, all);
  fitRow();
}

const shownCount = () => nav.querySelectorAll(".bm-slot:not(.bm-more):not([hidden])").length;

/** Show as many items as fit on one line; the rest go behind "+N". */
function fitRow() {
  const strip = nav.querySelector(".bm-strip");
  if (!strip) return;
  closeMenu(); // it's anchored to a button that may be about to move or hide
  const more = strip.querySelector(".bm-more");
  const slots = [...strip.querySelectorAll(".bm-slot:not(.bm-more)")];
  for (const slot of [...slots, more]) slot.hidden = false;
  more.firstChild.textContent = `+${slots.length}`; // the widest it can get
  const width = (node) => node.getBoundingClientRect().width;
  const count = fitCount(slots.map(width), width(strip), width(more));
  slots.forEach((slot, i) => (slot.hidden = i >= count));
  const left = slots.length - count;
  more.hidden = left === 0;
  more.firstChild.textContent = `+${left}`;
  more.firstChild.setAttribute("aria-label", `${left} more on the bookmarks bar`);
}

// ---- The panel: search, and every folder ----

function closePanel({ refocus = false } = {}) {
  if (!panel) return;
  panel.remove();
  panel = null;
  if (refocus) nav.querySelector(".bm-all")?.focus();
}

function panelLink(item, query) {
  const a = bookmarkLink(item, "bm-link");
  const name = el("span", "bm-name");
  if (query) {
    for (const [text, matched] of highlight(item.title, query)) name.append(matched ? el("mark", "", text) : text);
    name.append(el("small", "", pathLabel(item.path)));
  } else {
    name.textContent = item.title;
  }
  a.append(favicon(item), name);
  return a;
}

/** A folder as a native <details>, filled the first time it opens so big collections stay quick. */
function panelFolder(folder, open = false) {
  const details = el("details", "bm-tree");
  const summary = el("summary", "bm-link");
  summary.append(icon("folder"), el("span", "bm-name", folder.title), el("small", "bm-count", String(folder.count)));
  details.append(summary);
  const fill = () => {
    if (details.childElementCount > 1) return;
    const inside = el("div", "bm-inside");
    inside.append(...folder.children.map((item) => (item.children ? panelFolder(item) : panelLink(item))));
    if (folder.children.length === 0) inside.append(el("p", "bm-empty", "This folder is empty."));
    details.append(inside);
  };
  if (open) {
    fill();
    details.open = true;
  }
  details.addEventListener("toggle", () => details.open && fill());
  return details;
}

function renderPanelList() {
  const query = panel.querySelector("input").value.trim();
  const list = panel.querySelector(".bm-list");
  const note = panel.querySelector(".bm-note");
  if (!query) {
    note.textContent = "";
    list.replaceChildren(...model.roots.map((root, i) => panelFolder(root, i === 0)));
    return;
  }
  const found = search(model.all, query);
  note.textContent =
    found.length === 0 ? `No bookmarks match “${query}”.`
    : found.length > MAX_RESULTS ? `First ${MAX_RESULTS} of ${found.length}. Add a word to narrow it down.`
    : `${found.length} of ${model.total}. Enter opens the first one.`;
  list.replaceChildren(...found.slice(0, MAX_RESULTS).map((item) => panelLink(item, query)));
}

function openPanel() {
  closeMenu();
  panel = el("aside", "bm-panel");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-labelledby", "bm-panel-heading");

  const head = el("div", "bm-panel-head");
  const heading = el("h2", "", "Bookmarks");
  heading.id = "bm-panel-heading";
  const close = button("bm-close", "×", () => closePanel({ refocus: true }));
  close.setAttribute("aria-label", "Close bookmarks");
  head.append(heading, close);

  const field = el("label", "bm-search");
  const input = el("input");
  input.type = "search";
  input.autocomplete = "off";
  input.spellcheck = false;
  input.placeholder = `Search ${model.total} bookmark${model.total === 1 ? "" : "s"}`;
  input.setAttribute("aria-label", "Search bookmarks");
  field.append(icon("search"), input);

  const note = el("p", "bm-note");
  note.setAttribute("role", "status");
  const list = el("div", "bm-list");

  input.addEventListener("input", renderPanelList);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      const [first] = search(model.all, input.value);
      if (first) openWithTabs(first.url, e.ctrlKey || e.metaKey);
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      list.querySelector("a, summary")?.focus();
    }
  });
  list.addEventListener("keydown", (e) => moveFocus(e, list));

  panel.append(head, field, note, list);
  nav.after(panel);
  renderPanelList();
  input.focus();
}

// ---- First visit ----

function renderCard() {
  const card = el("div", "bm-card");
  const text = el("p", "", "Chrome will ask you to allow it. Daily Safar only reads them, and sends them nowhere.");
  const actions = el("div", "bm-card-actions");
  const note = el("p", "bm-card-note");
  note.setAttribute("role", "status");
  actions.append(
    // Chrome only accepts a permission request straight from the click, so nothing is awaited first.
    button("bm-yes", "Show my bookmarks", async () => {
      if (await access.turnOn()) {
        if (!chrome.bookmarks) return location.reload(); // pick up the API that was just granted
        return refresh();
      }
      note.textContent = "Chrome didn't get your OK. Try again, or turn them on later in Settings.";
    }),
    button("bm-no", "No thanks", async () => {
      await access.turnOff();
      refresh();
    })
  );
  card.append(el("strong", "", "Want your bookmarks up here?"), text, actions, note);
  nav.className = "bookmarks bookmarks-ask";
  nav.replaceChildren(card);
  nav.hidden = false;
}

// ---- Loading ----

let loadId = 0;

/** Look at the permission and the choice again, reread the bookmarks, and show what fits. */
async function refresh() {
  const id = ++loadId;
  const state = await access.status();
  const tree = state === "on" && chrome.bookmarks ? await chrome.bookmarks.getTree() : null;
  if (id !== loadId) return; // a newer refresh is on its way
  model = tree && readTree(tree);
  if (!model) {
    closeMenu();
    closePanel();
    if (state === "ask") return renderCard();
    nav.hidden = true;
    return nav.replaceChildren();
  }
  listen();
  renderRow();
  if (panel) renderPanelList();
}

/** Follow changes made elsewhere: the bookmark star, the bookmark manager, sync. */
function listen() {
  if (listening) return;
  listening = true;
  let timer;
  const later = () => {
    clearTimeout(timer);
    timer = setTimeout(refresh, 200); // an import or a sync can fire hundreds at once
  };
  for (const name of EVENTS) chrome.bookmarks[name].addListener(later);
}

export function initBookmarks(root) {
  if (!access.isSupported()) return; // outside the extension: stay hidden
  nav = root;

  document.addEventListener("click", (e) => {
    // composedPath: a click on "back" replaces the menu's rows before this runs.
    const path = e.composedPath();
    if (menu && !path.includes(menu.box) && !path.includes(menu.button)) closeMenu();
    if (panel && !path.includes(panel) && !path.includes(nav)) closePanel();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (menu) closeMenu({ refocus: true });
    else if (panel) closePanel({ refocus: true });
  });

  let width = 0;
  new ResizeObserver(([entry]) => {
    if (entry.contentRect.width === width) return; // only the height changed
    width = entry.contentRect.width;
    fitRow();
  }).observe(nav);

  onBookmarksChoiceChange(refresh); // Settings, or another tab
  chrome.permissions.onRemoved.addListener(refresh); // taken away in Chrome's own settings
  refresh().catch((err) => console.warn("[Daily Safar] Bookmarks:", err));
}

// Rules for the bookmarks row and panel, with no DOM and no chrome.*: turning Chrome's bookmark
// tree into what the page shows, searching it, and deciding how much of the bar fits on one line.
// Everything here reads the tree; nothing ever changes a bookmark.

/** Links the page can't open from a new tab: scripts (bookmarklets) and inline data. */
const SKIPPED = /^\s*(javascript|data):/i;
/** Links a plain <a href> on an extension page can open. Others (chrome://, file://) go through chrome.tabs. */
const PLAIN = /^https?:/i;

export const isPlainLink = (url) => PLAIN.test(url);

/** A bookmark's name, or its site when it has none (icon-only bookmarks are common on the bar). */
export function displayTitle({ title, url }) {
  if (title?.trim()) return title.trim();
  if (!url) return "Untitled folder";
  try {
    return new URL(url).hostname.replace(/^www\./, "") || url;
  } catch {
    return url;
  }
}

/** The letter shown while a site has no icon. */
export const letterFor = (title) => (title.match(/[\p{L}\p{N}]/u)?.[0] ?? "•").toUpperCase();

function toItem(node) {
  if (node.url !== undefined) {
    return SKIPPED.test(node.url) ? null : { id: node.id, title: displayTitle(node), url: node.url };
  }
  if (!node.children) return null; // a separator, on browsers that have them
  const children = node.children.map(toItem).filter(Boolean);
  return { id: node.id, title: displayTitle(node), children, count: countLinks(children) };
}

const countLinks = (items) => items.reduce((n, item) => n + (item.children ? item.count : 1), 0);

// Chrome 134+ labels its top folders. Before that the bookmarks bar always has id "1".
const kindOf = (node) => node.folderType ?? (node.id === "1" ? "bookmarks-bar" : `id:${node.id}`);

/**
 * chrome.bookmarks.getTree() → { bar, roots, all, total }.
 * bar: items on the bookmarks bar, in order. roots: the top folders that hold something.
 * all: every link, flat, each with the path of folders it's in. total: how many links.
 * Someone signed in to Chrome can have two of a top folder (account and this device): they're merged.
 */
export function readTree(tree) {
  const merged = new Map();
  for (const node of tree?.[0]?.children ?? []) {
    const item = toItem(node);
    if (!item?.children) continue;
    const seen = merged.get(kindOf(node));
    if (seen) {
      seen.children.push(...item.children);
      seen.count += item.count;
    } else {
      merged.set(kindOf(node), item);
    }
  }
  const roots = [...merged.values()].filter((r) => r.children.length > 0);
  const all = [];
  const walk = (items, path) => {
    for (const item of items) {
      if (item.children) walk(item.children, [...path, item.title]);
      else all.push({ ...item, path });
    }
  };
  for (const root of roots) walk(root.children, [root.title]);
  return { bar: merged.get("bookmarks-bar")?.children ?? [], roots, all, total: all.length };
}

/** Lower case without accents, so "cafe" finds "Café". */
const fold = (text) => text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** "Recipes › Weeknight": where a result lives. The top folder is named only when it is the whole path. */
export const pathLabel = (path) => (path.length > 1 ? path.slice(1) : path).join(" › ");

/**
 * Links whose name, address or folder holds every word of the query. Best first: names that start
 * with it, then names with a word that starts with it, then other names, then the rest.
 */
export function search(all, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const score = (item) => {
    const title = fold(item.title);
    const rest = fold(`${item.url} ${item.path.join(" ")}`);
    if (!words.every((w) => title.includes(w) || rest.includes(w))) return null;
    if (title.startsWith(words.join(" "))) return 0;
    if (words.every((w) => ` ${title.replace(/[^\p{L}\p{N}]+/gu, " ")}`.includes(` ${w}`))) return 1;
    return words.every((w) => title.includes(w)) ? 2 : 3;
  };
  return all
    .map((item, order) => ({ item, order, score: score(item) }))
    .filter((r) => r.score !== null)
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .map((r) => r.item);
}

/** Split a name into [text, matched] parts, to highlight what the query matched. */
export function highlight(title, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  // Fold one character at a time, so positions in the folded text map back to the original.
  const chars = [...title];
  const starts = [];
  let folded = "";
  chars.forEach((c, i) => {
    for (const f of fold(c)) {
      starts.push(...Array(f.length).fill(i));
      folded += f;
    }
  });
  const hit = chars.map(() => false);
  for (const w of words) {
    for (let at = folded.indexOf(w); at !== -1; at = folded.indexOf(w, at + w.length)) {
      for (let i = at; i < at + w.length; i++) hit[starts[i]] = true;
    }
  }
  const parts = [];
  chars.forEach((c, i) => {
    const last = parts.at(-1);
    if (last && last[1] === hit[i]) last[0] += c;
    else parts.push([c, hit[i]]);
  });
  return parts;
}

/**
 * How many items fit on one line. widths: each item's width. available: room for the items and,
 * unless they all fit, the "+N" button (moreWidth).
 */
export function fitCount(widths, available, moreWidth) {
  const total = widths.reduce((a, b) => a + b, 0);
  if (total <= available) return widths.length;
  let used = moreWidth;
  let count = 0;
  while (count < widths.length && used + widths[count] <= available) used += widths[count++];
  return count;
}

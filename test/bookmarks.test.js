import { test } from "node:test";
import assert from "node:assert/strict";
import {
  readTree, search, highlight, fitCount, displayTitle, letterFor, pathLabel, isPlainLink,
} from "../src/bookmarks.js";

const link = (id, title, url = `https://${id}.example/`) => ({ id, title, url });
const folder = (id, title, children, extra = {}) => ({ id, title, children, ...extra });
const tree = (...roots) => [{ id: "0", title: "", children: roots }];

const SAMPLE = tree(
  folder("1", "Bookmarks bar", [
    link("mail", "Mail"),
    folder("10", "Recipes", [
      link("lentil", "Lentil soup"),
      folder("11", "Weeknight", [link("tomato", "Tomato soup in 20 minutes")]),
    ]),
    link("docs", ""),
  ]),
  folder("2", "Other bookmarks", [link("kitchen", "Soup kitchen sign-up"), link("cafe", "Café hours")]),
  folder("3", "Mobile bookmarks", [])
);

test("readTree: the bar in order, folders with counts, and every link with its path", () => {
  const { bar, roots, all, total } = readTree(SAMPLE);
  assert.deepEqual(bar.map((i) => i.title), ["Mail", "Recipes", "docs.example"]);
  assert.equal(bar[1].count, 2, "counts links in nested folders too");
  assert.deepEqual(roots.map((r) => [r.title, r.count]), [["Bookmarks bar", 4], ["Other bookmarks", 2]], "empty top folders are left out");
  assert.equal(total, 6);
  assert.deepEqual(all.find((i) => i.id === "tomato").path, ["Bookmarks bar", "Recipes", "Weeknight"]);
});

test("readTree: finds the bar by folderType, and merges the account's and this device's folders", () => {
  const { bar, roots } = readTree(tree(
    folder("7", "Bookmarks bar", [link("a", "A")], { folderType: "bookmarks-bar", syncing: true }),
    folder("8", "Other bookmarks", [link("b", "B")], { folderType: "other" }),
    folder("9", "Bookmarks bar", [link("c", "C")], { folderType: "bookmarks-bar", syncing: false })
  ));
  assert.deepEqual(bar.map((i) => i.title), ["A", "C"]);
  assert.deepEqual(roots.map((r) => [r.title, r.count]), [["Bookmarks bar", 2], ["Other bookmarks", 1]]);
});

test("readTree: leaves out bookmarklets, keeps browser pages, and survives an empty tree", () => {
  const { bar, total } = readTree(tree(folder("1", "Bookmarks bar", [
    link("x", "Clip it", "javascript:void(0)"),
    link("y", "Extensions", "chrome://extensions/"),
  ])));
  assert.deepEqual(bar.map((i) => i.title), ["Extensions"]);
  assert.equal(total, 1);
  assert.deepEqual(readTree([]), { bar: [], roots: [], all: [], total: 0 });
  assert.deepEqual(readTree(undefined).bar, []);
});

test("names, letters and link kinds", () => {
  assert.equal(displayTitle({ title: "  ", url: "https://www.example.com/a" }), "example.com");
  assert.equal(displayTitle({ title: "", children: [] }), "Untitled folder");
  assert.equal(letterFor("«élan»"), "É");
  assert.equal(letterFor("→"), "•");
  assert.ok(isPlainLink("https://example.com"));
  assert.ok(!isPlainLink("chrome://settings"));
  assert.ok(!isPlainLink("file:///tmp/a.html"));
});

test("search: every word must match a name, address or folder; best matches first", () => {
  const { all } = readTree(SAMPLE);
  const titles = (q) => search(all, q).map((i) => i.title);
  assert.deepEqual(titles("soup"), ["Soup kitchen sign-up", "Lentil soup", "Tomato soup in 20 minutes"]);
  assert.deepEqual(titles("SOUP min"), ["Tomato soup in 20 minutes"]);
  assert.deepEqual(titles("weeknight"), ["Tomato soup in 20 minutes"], "by folder");
  assert.deepEqual(titles("docs.example"), ["docs.example"]);
  assert.deepEqual(titles("cafe"), ["Café hours"], "accents don't matter");
  assert.deepEqual(titles("   "), []);
  assert.deepEqual(titles("zebra"), []);
});

test("pathLabel names the folder, or the top folder when there is nothing deeper", () => {
  assert.equal(pathLabel(["Bookmarks bar", "Recipes", "Weeknight"]), "Recipes › Weeknight");
  assert.equal(pathLabel(["Other bookmarks"]), "Other bookmarks");
});

test("highlight splits a name around what matched, and never changes the name", () => {
  assert.deepEqual(highlight("Lentil soup", "soup"), [["Lentil ", false], ["soup", true]]);
  assert.deepEqual(highlight("Café hours", "cafe"), [["Café", true], [" hours", false]]);
  assert.deepEqual(highlight("Mail", "zzz"), [["Mail", false]]);
  for (const name of ["İstanbul 🍲 soup", "ﬁle", "a.b*c"]) {
    assert.equal(highlight(name, "s a. i").map(([t]) => t).join(""), name);
  }
});

test("fitCount keeps room for the +N button only when something is left over", () => {
  assert.equal(fitCount([100, 100, 100], 300, 40), 3, "all fit exactly: no button needed");
  assert.equal(fitCount([100, 100, 100], 299, 40), 2);
  assert.equal(fitCount([100, 100, 100], 230, 40), 1);
  assert.equal(fitCount([100], 50, 40), 0);
  assert.equal(fitCount([], 50, 40), 0);
});

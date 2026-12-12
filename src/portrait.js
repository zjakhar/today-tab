// Draws a hero's portrait as an SVG from layers: background and outfit in the class color, then
// skin, then hair. Built with DOM calls (no innerHTML), so nothing from storage is parsed as markup.

import { classInfo } from "./hero.js";

const NS = "http://www.w3.org/2000/svg";

function el(name, attrs) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

// Hair in two parts: "back" is drawn behind the head, "front" over it. 100×100 viewBox,
// head centred at (50, 44) with radius 20.
const HAIR = {
  short: {
    front: ["M30 44 C29 25 40 19 51 19 C63 19 71 27 70 43 C66 34 58 30 50 31 C41 31 34 36 30 44 Z"],
  },
  long: {
    back: ["M29 42 C28 23 40 17 50 17 C61 17 72 23 71 42 L73 74 L61 74 L60 48 L40 48 L39 74 L27 74 Z"],
    front: ["M30 42 C30 26 40 20 50 20 C61 20 70 26 70 42 C65 32 58 29 50 29 C42 29 35 33 30 42 Z"],
  },
  curly: {
    circles: [[33, 37, 8], [39, 28, 9], [50, 23, 10], [61, 28, 9], [67, 37, 8]],
  },
  bun: {
    circles: [[50, 15, 8]],
    front: ["M30 44 C29 25 40 20 50 20 C61 20 71 26 70 43 C65 33 58 30 50 30 C42 30 35 35 30 44 Z"],
  },
  buzz: {
    front: ["M31 40 C32 27 41 22 50 22 C59 22 68 27 69 40 C63 33 57 31 50 31 C43 31 37 33 31 40 Z"],
    opacity: "0.75",
  },
  none: {},
};

// Loot from bosses (src/data/bosses.json), as [tag, attributes] shapes on the same 100×100 grid.
const GOLD = "#e2b23c";
const ACCESSORIES = {
  "gilded-crown": [["path", { d: "M34 24 L36 10 L43 18 L50 7 L57 18 L64 10 L66 24 Z", fill: GOLD, stroke: "#a87d1c", "stroke-width": 1 }],
    ["circle", { cx: 50, cy: 18, r: 2.2, fill: "#c43d3d" }]],
  "pointed-hat": [["path", { d: "M27 30 L50 -2 L73 30 Z", fill: "#3c3f8f" }], ["ellipse", { cx: 50, cy: 29, rx: 27, ry: 4, fill: "#2f3175" }],
    ["circle", { cx: 45, cy: 17, r: 1.6, fill: GOLD }], ["circle", { cx: 55, cy: 10, r: 1.3, fill: GOLD }]],
  laurel: [["path", { d: "M31 36 C30 26 38 21 44 20", stroke: "#4f8a3a", "stroke-width": 4, fill: "none", "stroke-linecap": "round" }],
    ["path", { d: "M69 36 C70 26 62 21 56 20", stroke: "#4f8a3a", "stroke-width": 4, fill: "none", "stroke-linecap": "round" }]],
  headband: [["path", { d: "M30 37 C38 31 62 31 70 37 L70 41 C62 35 38 35 30 41 Z", fill: "#c43d3d" }],
    ["path", { d: "M69 38 L77 44 L71 46 Z", fill: "#c43d3d" }]],
  "round-glasses": [["circle", { cx: 43, cy: 46, r: 5, fill: "none", stroke: "#2b2523", "stroke-width": 1.6 }],
    ["circle", { cx: 57, cy: 46, r: 5, fill: "none", stroke: "#2b2523", "stroke-width": 1.6 }],
    ["path", { d: "M48 46 L52 46", stroke: "#2b2523", "stroke-width": 1.6 }]],
  monocle: [["circle", { cx: 57, cy: 46, r: 5.2, fill: "#ffffff", "fill-opacity": "0.25", stroke: GOLD, "stroke-width": 1.8 }],
    ["path", { d: "M61 50 Q64 58 60 66", stroke: GOLD, "stroke-width": 1, fill: "none" }]],
  scarf: [["path", { d: "M36 64 C44 70 56 70 64 64 L66 70 C56 77 44 77 34 70 Z", fill: "#d8693a" }],
    ["path", { d: "M56 71 L60 88 L66 86 L62 70 Z", fill: "#c25a2f" }]],
  medal: [["path", { d: "M45 68 L50 80 L55 68", stroke: "#3d63b8", "stroke-width": 3, fill: "none" }],
    ["circle", { cx: 50, cy: 83, r: 5, fill: GOLD, stroke: "#a87d1c", "stroke-width": 1 }]],
};

/** An <svg> of the hero. `size` is the rendered width and height in px. */
export function portrait(hero, size = 96) {
  const color = classInfo(hero.classId)?.color ?? "#777";
  const { skin, hair, hairColor } = hero.look;
  const style = HAIR[hair] ?? HAIR.none;

  const svg = el("svg", { viewBox: "0 0 100 100", width: size, height: size, class: "portrait", "aria-hidden": "true" });
  const clip = el("clipPath", { id: `clip-${Math.random().toString(36).slice(2)}` });
  clip.append(el("circle", { cx: 50, cy: 50, r: 50 }));
  svg.append(clip);

  const g = el("g", { "clip-path": `url(#${clip.id})` });
  g.append(el("rect", { width: 100, height: 100, fill: color, opacity: "0.18" }));
  for (const d of style.back ?? []) g.append(el("path", { d, fill: hairColor }));
  // Outfit, neck, head
  g.append(el("path", { d: "M18 100 C18 78 32 68 50 68 C68 68 82 78 82 100 Z", fill: color }));
  g.append(el("path", { d: "M42 74 L50 84 L58 74 Z", fill: "#ffffff", opacity: "0.35" }));
  g.append(el("rect", { x: 44, y: 58, width: 12, height: 13, rx: 3, fill: skin }));
  g.append(el("circle", { cx: 50, cy: 44, r: 20, fill: skin }));
  // Face
  g.append(el("circle", { cx: 43, cy: 46, r: 1.9, fill: "#2b2523" }));
  g.append(el("circle", { cx: 57, cy: 46, r: 1.9, fill: "#2b2523" }));
  g.append(el("path", { d: "M45 53 Q50 57 55 53", stroke: "#2b2523", "stroke-width": 1.6, fill: "none", "stroke-linecap": "round" }));
  // Hair on top
  for (const [cx, cy, r] of style.circles ?? []) g.append(el("circle", { cx, cy, r, fill: hairColor }));
  for (const d of style.front ?? []) g.append(el("path", { d, fill: hairColor, opacity: style.opacity ?? "1" }));
  // Loot being worn (won from bosses), drawn last so it sits on top.
  for (const id of Object.values(hero.equipped ?? {})) for (const shape of ACCESSORIES[id] ?? []) g.append(el(shape[0], shape[1]));
  svg.append(g);
  return svg;
}

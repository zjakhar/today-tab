// Draws Pet and Monster mode creatures as SVG: one of six body shapes in a color, sized by growth
// stage, with a face for the mood. All original designs. Built with DOM calls (no innerHTML).

import * as pet from "./pet.js";
import * as monsters from "./monsters.js";

const NS = "http://www.w3.org/2000/svg";

function el(name, attrs) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

// Extra parts drawn behind the body, per shape (100×100 grid, body centred at 50, 60).
const BEHIND = {
  eared: (c) => [el("path", { d: "M26 48 L22 14 L44 36 Z", fill: c }), el("path", { d: "M74 48 L78 14 L56 36 Z", fill: c }),
    el("path", { d: "M28 40 L26 22 L38 34 Z", fill: "#fff", opacity: "0.35" }), el("path", { d: "M72 40 L74 22 L62 34 Z", fill: "#fff", opacity: "0.35" })],
  leafy: (c) => [el("path", { d: "M50 30 C40 10 58 4 62 14 C66 24 54 28 50 30 Z", fill: "#4f9a43" }),
    el("path", { d: "M50 30 C44 18 34 18 32 24 C30 30 42 32 50 30 Z", fill: "#6fbf5f" })],
  finned: (c) => [el("path", { d: "M50 24 C58 30 60 38 56 42 L44 42 C40 36 44 28 50 24 Z", fill: c, opacity: "0.8" }),
    el("path", { d: "M84 66 L98 56 L96 78 Z", fill: c, opacity: "0.8" })],
  winged: (c) => [el("path", { d: "M30 56 C8 40 4 62 14 74 C20 80 28 72 32 66 Z", fill: c, opacity: "0.7" }),
    el("path", { d: "M70 56 C92 40 96 62 86 74 C80 80 72 72 68 66 Z", fill: c, opacity: "0.7" })],
  cloud: () => [],
  round: () => [],
};

const BODY = {
  cloud: (c) => [el("circle", { cx: 34, cy: 62, r: 18, fill: c }), el("circle", { cx: 66, cy: 62, r: 18, fill: c }),
    el("circle", { cx: 50, cy: 50, r: 22, fill: c }), el("rect", { x: 22, y: 62, width: 56, height: 22, rx: 11, fill: c })],
  default: (c) => [el("ellipse", { cx: 50, cy: 60, rx: 32, ry: 28, fill: c })],
};

const FACES = {
  happy: [["path", { d: "M38 56 Q42 51 46 56", stroke: "#2b2523", "stroke-width": 2.4, fill: "none", "stroke-linecap": "round" }],
    ["path", { d: "M54 56 Q58 51 62 56", stroke: "#2b2523", "stroke-width": 2.4, fill: "none", "stroke-linecap": "round" }],
    ["path", { d: "M42 64 Q50 73 58 64 Z", fill: "#2b2523" }]],
  content: [["circle", { cx: 42, cy: 55, r: 3, fill: "#2b2523" }], ["circle", { cx: 58, cy: 55, r: 3, fill: "#2b2523" }],
    ["path", { d: "M44 65 Q50 69 56 65", stroke: "#2b2523", "stroke-width": 2, fill: "none", "stroke-linecap": "round" }]],
  curious: [["circle", { cx: 42, cy: 55, r: 4, fill: "#2b2523" }], ["circle", { cx: 58, cy: 55, r: 4, fill: "#2b2523" }],
    ["circle", { cx: 43, cy: 53.5, r: 1.3, fill: "#fff" }], ["circle", { cx: 59, cy: 53.5, r: 1.3, fill: "#fff" }],
    ["circle", { cx: 50, cy: 66, r: 2.5, fill: "#2b2523" }]],
  sleepy: [["path", { d: "M37 56 L47 56", stroke: "#2b2523", "stroke-width": 2.4, "stroke-linecap": "round" }],
    ["path", { d: "M53 56 L63 56", stroke: "#2b2523", "stroke-width": 2.4, "stroke-linecap": "round" }],
    ["ellipse", { cx: 50, cy: 66, rx: 3, ry: 2, fill: "#2b2523" }],
    ["text", { x: 72, y: 34, "font-size": 14, "font-family": "sans-serif", fill: "#6b6a65", text: "z" }]],
  sad: [["circle", { cx: 42, cy: 56, r: 3, fill: "#2b2523" }], ["circle", { cx: 58, cy: 56, r: 3, fill: "#2b2523" }],
    ["path", { d: "M37 50 L46 52", stroke: "#2b2523", "stroke-width": 1.8, "stroke-linecap": "round" }],
    ["path", { d: "M63 50 L54 52", stroke: "#2b2523", "stroke-width": 1.8, "stroke-linecap": "round" }],
    ["path", { d: "M44 68 Q50 63 56 68", stroke: "#2b2523", "stroke-width": 2, fill: "none", "stroke-linecap": "round" }]],
};

/**
 * shape: round | eared | cloud | leafy | finned | winged. scale: 0–1 (growth). mood: a FACES key.
 * egg: draw a speckled egg instead. stage: 0–2 for monsters (later stages get a crest and markings).
 */
export function creatureArt({ shape = "round", color = "#7fb069", scale = 1, mood = "content", egg = false, stage = 0, size = 96 }) {
  const svg = el("svg", { viewBox: "0 0 100 100", width: size, height: size, class: "creature-art", "aria-hidden": "true" });
  if (egg) {
    svg.append(el("ellipse", { cx: 50, cy: 58, rx: 24, ry: 31, fill: "#f3ead8", stroke: color, "stroke-width": 3 }));
    for (const [x, y, r] of [[42, 48, 4], [58, 60, 5], [46, 72, 3.5], [60, 42, 3]]) svg.append(el("circle", { cx: x, cy: y, r, fill: color, opacity: "0.7" }));
    return svg;
  }
  // Scale around the feet, so smaller stages sit on the same ground line.
  const g = el("g", { transform: `translate(${50 - 50 * scale} ${90 - 90 * scale}) scale(${scale})` });
  g.append(el("ellipse", { cx: 50, cy: 90, rx: 28, ry: 4, fill: "#000", opacity: "0.12" }));
  for (const part of (BEHIND[shape] ?? BEHIND.round)(color)) g.append(part);
  for (const part of (BODY[shape] ?? BODY.default)(color)) g.append(part);
  g.append(el("ellipse", { cx: 50, cy: 70, rx: 16, ry: 12, fill: "#fff", opacity: "0.3" }));
  if (stage >= 1) g.append(el("path", { d: "M28 70 L34 74 L28 78 M72 70 L66 74 L72 78", stroke: "#fff", "stroke-width": 2.5, fill: "none", opacity: "0.6" }));
  if (stage >= 2) g.append(el("path", { d: "M40 34 L44 22 L50 32 L56 22 L60 34 Z", fill: "#f2c14e", stroke: "#b8862b", "stroke-width": 1 }));
  for (const [tag, attrs] of FACES[mood] ?? FACES.content) {
    const { text, ...rest } = attrs;
    const node = el(tag, rest);
    if (text) node.textContent = text;
    g.append(node);
  }
  svg.append(g);
  return svg;
}

/** The pet at its stage and mood. status: { stage, mood } (from logic.petStatus). */
export function petArt(p, status, size = 96) {
  const species = pet.speciesInfo(p.species);
  return creatureArt({ shape: species.shape, color: p.color, size, egg: status.stage.id === "egg", scale: status.stage.scale, mood: status.mood });
}

/** A monster at its evolution stage. */
export function monsterArt(creature, size = 96) {
  const line = monsters.lineInfo(creature.line);
  const stage = monsters.stageOf(creature);
  return creatureArt({ shape: line.shape, color: line.color, size, stage, scale: [0.7, 0.85, 1][stage], mood: "content" });
}

/** An unhatched egg, colored by its line. */
export function eggArt(egg, size = 96) {
  return creatureArt({ egg: true, color: monsters.lineInfo(egg.line).color, size });
}

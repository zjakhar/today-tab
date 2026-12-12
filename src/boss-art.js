// Draws a boss as an SVG from its type (bosses.json): a body in the boss's color, 1–3 eyes, and
// horns on some. A restless (raging) boss gets angry brows and a red glow. Built with DOM calls.

import { bossType } from "./bosses.js";

const NS = "http://www.w3.org/2000/svg";

function el(name, attrs) {
  const node = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

const EYES = { 1: [[50]], 2: [[40], [60]], 3: [[36], [50], [64]] };

/** An <svg> of the boss. `defeated` greys it out (for trophies). */
export function bossArt(typeId, { size = 72, raging = false, defeated = false } = {}) {
  const type = bossType(typeId);
  const svg = el("svg", { viewBox: "0 0 100 100", width: size, height: size, class: "boss-art", "aria-hidden": "true" });
  const g = el("g", defeated ? { opacity: "0.45", filter: "grayscale(1)" } : {});

  if (raging) g.append(el("circle", { cx: 50, cy: 56, r: 46, fill: "#e0452f", opacity: "0.18" }));
  if (type.horns) {
    g.append(el("path", { d: "M26 40 L16 12 L38 30 Z", fill: "#e9e1cf" }));
    g.append(el("path", { d: "M74 40 L84 12 L62 30 Z", fill: "#e9e1cf" }));
  }
  // Body: a rounded lump with little feet
  g.append(el("path", { d: "M14 86 C10 50 26 24 50 24 C74 24 90 50 86 86 Z", fill: type.color }));
  g.append(el("ellipse", { cx: 32, cy: 88, rx: 10, ry: 5, fill: type.color }));
  g.append(el("ellipse", { cx: 68, cy: 88, rx: 10, ry: 5, fill: type.color }));
  g.append(el("path", { d: "M24 74 C36 80 64 80 76 74", stroke: "#000", "stroke-opacity": "0.15", "stroke-width": 3, fill: "none" }));

  for (const [x] of EYES[type.eyes] ?? EYES[2]) {
    g.append(el("circle", { cx: x, cy: 50, r: 6.5, fill: "#fffbe8" }));
    g.append(el("circle", { cx: x, cy: 51.5, r: 3, fill: "#1f1a17" }));
    if (raging) g.append(el("path", { d: `M${x - 8} 40 L${x + 7} 45`, stroke: "#1f1a17", "stroke-width": 3, "stroke-linecap": "round" }));
  }
  // Mouth with two teeth
  g.append(el("path", { d: "M38 66 Q50 74 62 66", stroke: "#1f1a17", "stroke-width": 2.5, fill: "none", "stroke-linecap": "round" }));
  g.append(el("path", { d: "M42 67.5 L44.5 72 L47 69.5 Z M58 67.5 L55.5 72 L53 69.5 Z", fill: "#fffbe8" }));

  svg.append(g);
  return svg;
}

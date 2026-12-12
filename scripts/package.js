// Builds the Chrome Web Store upload: dist/daily-safar-<version>.zip, holding only the files the
// extension runs (no tests, docs or node_modules). Run with `npm run package`.
//
// The store assigns its own extension id, so the manifest's "key" (which pins the id for local
// development) is left out of the zip; the store rejects uploads that have one.
// A Google OAuth client of type "Chrome extension" works for one extension id only, so the store
// build uses its own client: store.json → googleClientId (a client id is not a secret).
// No zip library: a zip with deflate is small to write by hand (zlib does the compression).

import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { deflateRawSync } from "node:zlib";

const ROOT = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const INCLUDE = [
  "background.js", "newtab.html", "hero.html", "projects.html", "settings.html", "pet.html", "monsters.html",
  "newtab.css", "hero.css", "projects.css", "skins.css", "src", "icons",
];
const SKIP = (path) => path.endsWith(".svg") && path.startsWith("icons"); // the PNGs are what Chrome uses

function files(path) {
  const full = join(ROOT, path);
  if (statSync(full).isDirectory()) return readdirSync(full).flatMap((name) => files(join(path, name)));
  return [path.split(sep).join("/")];
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const byte of buf) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A zip (deflate, no extras) of [name, Buffer] entries. */
export function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const DOS_TIME = 0, DOS_DATE = (2026 - 1980) << 9 | 1 << 5 | 1; // fixed: the same input gives the same zip
  for (const [name, data] of entries) {
    const nameBuf = Buffer.from(name, "utf8");
    const packed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
    local.writeUInt16LE(8, 8); local.writeUInt16LE(DOS_TIME, 10); local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14); local.writeUInt32LE(packed.length, 18); local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
    locals.push(local, nameBuf, packed);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(8, 10); central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const centralSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(centralSize, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

export function storeManifest(manifest, store = {}) {
  const { key, ...rest } = manifest;
  if (store.googleClientId) rest.oauth2 = { ...rest.oauth2, client_id: store.googleClientId };
  return rest;
}

function readStoreConfig() {
  try {
    return JSON.parse(readFileSync(join(ROOT, "store.json"), "utf8"));
  } catch {
    return {};
  }
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(sep).join("/").split("/").pop())) {
  const manifest = JSON.parse(readFileSync(join(ROOT, "manifest.json"), "utf8"));
  const store = readStoreConfig();
  if (!store.googleClientId) console.warn("Warning: store.json has no googleClientId; Google Calendar sign-in will only work in the dev copy.");
  const entries = [["manifest.json", Buffer.from(JSON.stringify(storeManifest(manifest, store), null, 2) + "\n")]];
  for (const path of INCLUDE.flatMap(files).filter((p) => !SKIP(p)).sort()) entries.push([path, readFileSync(join(ROOT, path))]);
  mkdirSync(join(ROOT, "dist"), { recursive: true });
  const out = join(ROOT, "dist", `daily-safar-${manifest.version}.zip`);
  writeFileSync(out, zip(entries));
  console.log(`${relative(ROOT, out)}: ${entries.length} files, ${(statSync(out).size / 1024).toFixed(0)} KB`);
}

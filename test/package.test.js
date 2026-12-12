import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { storeManifest, zip } from "../scripts/package.js";

const manifest = JSON.parse(readFileSync("manifest.json", "utf8"));

test("the store manifest has no key, and swaps in the store's Google client when set", () => {
  assert.ok(manifest.key, "the dev manifest pins its id");
  const plain = storeManifest(manifest);
  assert.equal(plain.key, undefined);
  assert.equal(plain.oauth2.client_id, manifest.oauth2.client_id);
  const store = storeManifest(manifest, { googleClientId: "123-abc.apps.googleusercontent.com" });
  assert.equal(store.oauth2.client_id, "123-abc.apps.googleusercontent.com");
  assert.deepEqual(store.oauth2.scopes, manifest.oauth2.scopes);
  assert.equal(manifest.oauth2.client_id.endsWith(".apps.googleusercontent.com"), true, "the dev manifest is untouched");
});

test("zip writes a valid archive header and directory", () => {
  const buf = zip([["a.txt", Buffer.from("hello")]]);
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  assert.equal(buf.readUInt32LE(buf.length - 22), 0x06054b50);
  assert.equal(buf.readUInt16LE(buf.length - 22 + 10), 1);
});

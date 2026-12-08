import assert from "node:assert/strict";
import { access, realpath } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
const fromGot = createRequire(import.meta.resolve("got-scraping"));
const assets = path.join(path.dirname(fromGot.resolve("header-generator")), "data_files");
const root = path.resolve(".next/standalone");
const standalone = path.join(root, path.relative(process.cwd(), assets));
for (const name of ["input-network-definition.zip", "header-network-definition.zip", "headers-order.json", "browser-helper-file.json"]) {
  const asset = path.join(standalone, name);
  await access(asset);
  assert.ok((await realpath(asset)).startsWith(root + path.sep), "Runtime asset must not resolve outside the standalone bundle");
}
console.log("PASS: Akinator compressed networks and JSON runtime data are present inside the standalone bundle.");

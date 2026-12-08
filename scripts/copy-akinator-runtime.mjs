import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { cp, mkdir } from "node:fs/promises";

// Static tracing misses zipped data. Copy only into the package's real location:
// tracing includes on pnpm aliases can materialize an empty directory in place
// of the original symlink, breaking the dependency's own module resolution.
const root = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const fromGot = createRequire(import.meta.resolve("got-scraping"));
const source = path.join(path.dirname(fromGot.resolve("header-generator")), "data_files");
const relative = path.relative(root, source);
if (relative.startsWith("..") || path.isAbsolute(relative)) throw Error("Runtime assets must stay within the project dependencies");
const target = path.join(root, ".next", "standalone", relative);
await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true, force: true });
console.log("Copied Akinator runtime assets:", relative);

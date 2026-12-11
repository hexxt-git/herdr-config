// Runs every *.test.mjs under herdr-logos/mods, each in its own node process. Exits non-zero if any fails.
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { spawnSync } from "node:child_process";

const root = new URL("..", import.meta.url).pathname;
const tests = [];
const walk = dir => {
  for (const name of readdirSync(dir)) {
    if (name.startsWith(".") || name === "node_modules") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path);
    else if (name.endsWith(".test.mjs")) tests.push(path);
  }
};
walk(join(root, "herdr-logos/mods"));

let failed = 0;
for (const file of tests.sort()) {
  const r = spawnSync(process.execPath, ["--import", join(root, "tools/register.mjs"), file], { encoding: "utf8" });
  const ok = r.status === 0;
  if (!ok) failed++;
  console.log(`${ok ? "✓" : "✗"} ${relative(root, file)}`);
  if (!ok) console.log((r.stdout + r.stderr).trim().split("\n").map(l => `    ${l}`).join("\n"));
}
console.log(`\n${tests.length - failed} of ${tests.length} passed`);
process.exit(failed ? 1 : 0);

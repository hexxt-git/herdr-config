// Runs Herdr's own load check (`herdr-app check <folder>`) on every mod in herdr-logos/mods. Needs Herdr
// installed. Exits non-zero if any mod fails to load.
import { readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const mods = join(new URL("..", import.meta.url).pathname, "herdr-logos/mods");
let failed = 0, count = 0;
for (const name of readdirSync(mods).sort()) {
  const dir = join(mods, name);
  if (!existsSync(join(dir, "main.js"))) continue;
  count++;
  const r = spawnSync("herdr-app", ["check", dir], { encoding: "utf8" });
  const ok = r.status === 0;
  if (!ok) failed++;
  console.log(`${ok ? "✓" : "✗"} ${name}`);
  if (!ok) console.log((r.stdout + r.stderr).split("\n").filter(l => l && !l.includes(" WARN ")).map(l => `    ${l}`).join("\n"));
}
console.log(`\n${count - failed} of ${count} load`);
process.exit(failed ? 1 : 0);

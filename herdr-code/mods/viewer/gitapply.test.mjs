// node mods/viewer/gitapply.test.mjs: hunk staging as the Diff view does it, against a real Git repo.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDiff, hunkPatch, findConflicts } from "./gitparse.js";

const dir = mkdtempSync(join(tmpdir(), "herdr-gitapply-"));
const git = (...args) => execFileSync("git", args, { cwd: dir, encoding: "utf8", env: { ...process.env, GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@example.com", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@example.com" } });
const apply = (patch, ...flags) => { const f = join(dir, ".p.patch"); writeFileSync(f, patch); try { git("apply", ...flags, "--whitespace=nowarn", f); } finally { rmSync(f); } };

try {
  git("init", "-q");
  const name = "src file.js";
  const lines = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`);
  writeFileSync(join(dir, name), lines.join("\n") + "\n");
  git("add", "."); git("commit", "-qm", "base");

  lines[2] = "line 3 changed";
  lines[30] = "line 31 changed";
  writeFileSync(join(dir, name), lines.join("\n") + "\n");

  const { files } = parseDiff(git("diff", "--no-color", "--", name));
  assert.equal(files.length, 1);
  assert.equal(files[0].hunks.length, 2);

  // Stage only the second hunk.
  const h2 = files[0].hunks[1];
  apply(hunkPatch(h2.file.header, [h2.header, ...h2.lines]), "--cached");
  const staged = git("diff", "--cached", "--no-color");
  assert.ok(staged.includes("+line 31 changed"));
  assert.ok(!staged.includes("+line 3 changed"));

  // Unstage it again from the staged diff.
  const s = parseDiff(staged).files[0].hunks[0];
  apply(hunkPatch(s.file.header, [s.header, ...s.lines]), "--cached", "--reverse");
  assert.equal(git("diff", "--cached"), "");

  // Revert the first hunk in the working tree.
  const h1 = parseDiff(git("diff", "--no-color", "--", name)).files[0].hunks[0];
  apply(hunkPatch(h1.file.header, [h1.header, ...h1.lines]), "--reverse");
  const now = readFileSync(join(dir, name), "utf8");
  assert.ok(now.includes("line 3\n"));
  assert.ok(now.includes("line 31 changed"));

  // A file without a final newline keeps its "\ No newline" marker in the hunk.
  writeFileSync(join(dir, "tail.txt"), "a\nb");
  git("add", "tail.txt"); git("commit", "-qm", "tail");
  writeFileSync(join(dir, "tail.txt"), "a\nc");
  const t = parseDiff(git("diff", "--no-color", "--", "tail.txt")).files[0].hunks[0];
  apply(hunkPatch(t.file.header, [t.header, ...t.lines]), "--cached");
  assert.ok(git("diff", "--cached", "--no-color").includes("+c"));

  // A real merge conflict parses into its two sides.
  git("checkout", "-qb", "other");
  writeFileSync(join(dir, "tail.txt"), "a\nfrom other\n"); git("commit", "-qam", "other");
  git("checkout", "-q", "-");
  git("reset", "-q", "--hard");
  writeFileSync(join(dir, "tail.txt"), "a\nfrom main\n"); git("commit", "-qam", "main");
  try { git("merge", "-q", "other"); } catch {}
  const conflicts = findConflicts(readFileSync(join(dir, "tail.txt"), "utf8"));
  assert.equal(conflicts.length, 1);
  assert.deepEqual(conflicts[0].ours, ["from main"]);
  assert.deepEqual(conflicts[0].theirs, ["from other"]);
  console.log("gitapply.test.mjs: ok");
} finally {
  rmSync(dir, { recursive: true, force: true });
}

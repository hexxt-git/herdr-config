// node --import ../../tools/register.mjs status.test.mjs (npm test from the repo runs it)
// The code tab's status bar: it must draw in every mode (a bad style call here once replaced the whole tab
// with "This view could not be rendered"), keep quiet when saved, and keep the mode switch when narrow.
import assert from "node:assert/strict";
import { theme } from "herdr";
import { textOf } from "herdr-test";
import { TextKind } from "./text.js";

const shown = parts => [...parts.left, ...parts.right].flatMap(p => textOf(p));
function kind({ dirty = false, width = 1200, mode = "edit" } = {}) {
  const k = new TextKind({ path: "/r/src/app.js", props: { mode }, size: { width, height: 800 } });
  Object.assign(k, { state: { value: () => "a\nb\n" }, lines: 2, bytes: 4, dirty });
  k.git.repo = { root: "/r", rel: "src/app.js", on: null };
  k.git.blame = null;
  return k;
}

for (const mode of ["edit", "diff", "blame", "history"]) {
  const text = shown(kind({ mode }).status(theme()));
  assert.ok(text.includes("JavaScript"), `${mode}: shows the language`);
}

// Saved is the normal state: only unsaved edits are worth a mark.
assert.ok(!shown(kind().status(theme())).includes("Saved"));
assert.ok(shown(kind({ dirty: true }).status(theme())).includes("Unsaved"));

// A narrow tab still offers Edit / Diff / Blame / History.
const narrow = shown(kind({ width: 420 }).status(theme()));
for (const label of ["Edit", "Diff", "Blame", "History"]) assert.ok(narrow.includes(label), `narrow bar keeps ${label}`);

console.log("status.test.mjs: ok");

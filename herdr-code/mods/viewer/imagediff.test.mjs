// node --import ../../tools/register.mjs imagediff.test.mjs (npm test from the repo runs it)
// Which two versions an image diff compares, and how its change is put into words.
import assert from "node:assert/strict";
import { sides, changeText, ImageDiff } from "./imagediff.js";

// Unstaged: the index against the file on disk, as `git diff` does (not HEAD: staged edits aren't "unstaged").
assert.deepEqual(sides("index", "a.png"), { before: ":a.png", after: "file" });
// Staged: HEAD against the index; a renamed image is looked up in HEAD under its old name.
assert.deepEqual(sides("staged", "new.png", "old.png"), { before: "HEAD:old.png", after: ":new.png" });
assert.deepEqual(sides("staged", "a.png"), { before: "HEAD:a.png", after: ":a.png" });
// A new file has nothing before it.
assert.deepEqual(sides("untracked", "a.png"), { before: null, after: "file" });

const info = (changed, total = 10000) => ({ before: [100, 100], after: [100, 100], changed, total });
assert.equal(changeText(info(0)), "No visible change");
// A few pixels in a big picture read as a count, not "0.0%".
assert.equal(changeText(info(7, 4_000_000)), "7 px changed");
assert.equal(changeText(info(250)), "2.5% changed");
assert.equal(changeText(info(4200)), "42% changed");
assert.equal(changeText({ before: null, after: [1, 1], changed: 1, total: 1 }), "New image");
assert.equal(changeText({ before: [1, 1], after: null, changed: 1, total: 1 }), "Deleted image");

// The mode is one choice for every image diff, not remembered per file: Herdr scopes a viewer tab's
// localStorage to its file, so it has to live in shared state.
const v = { pictureAdded() {} };
const first = new ImageDiff(v, { root: "/r", rel: "a.png", against: "index" });
first.setMode("heat", { notify() {} });
localStorage.clear();
assert.equal(new ImageDiff(v, { root: "/r", rel: "other/b.svg", against: "staged" }).mode, "heat");

console.log("imagediff.test.mjs: ok");

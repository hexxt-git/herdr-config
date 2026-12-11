// node mods/viewer/syntax.test.mjs
import assert from "node:assert/strict";
import { highlightLines, grammarFor } from "./syntax.js";

const t = { ansi1: "r", ansi2: "g", ansi3: "y", ansi4: "b", ansi5: "m", ansi6: "c", dim: "d" };
assert.equal(grammarFor("src/a.ts"), "typescript");
assert.equal(grammarFor("Dockerfile"), "docker");
assert.equal(grammarFor("notes.xyz"), null);

const lines = highlightLines('const a = "x"; /* one\ntwo */ f(1);', "javascript", t);
assert.equal(lines.length, 2);
assert.deepEqual(lines[0][0], { text: "const", color: "m" });
assert.ok(lines[0].some(p => p.text === '"x"' && p.color === "g"));
assert.ok(lines[1].some(p => p.text === "two */" && p.color === "d"), "a comment carries across lines");
assert.ok(lines[1].some(p => p.text === "f" && p.color === "b"));
assert.equal(lines.map(l => l.map(p => p.text).join("")).join("\n"), 'const a = "x"; /* one\ntwo */ f(1);');

assert.equal(highlightLines("{\n}\n", "json", t).length, 3);
console.log("syntax.test.mjs: ok");

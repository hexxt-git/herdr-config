// node mods/viewer/gitparse.test.mjs
import assert from "node:assert/strict";
import { parseBlame, parseLog, findConflicts, resolveConflict, innerChange, changedLines, offsetOf, lineAt, ownLines, UNCOMMITTED } from "./gitparse.js";

{
  const a = "a".repeat(40), b = "b".repeat(40);
  const out = [
    `${a} 1 1 2`, "author Ada", "author-mail <ada@example.com>", "author-time 100", "summary First", "filename x.js", "\tline one",
    `${a} 2 2`, "\tline two",
    `${UNCOMMITTED} 3 3 1`, "author Not Committed Yet", "author-time 200", "summary Version of x.js from x.js", "filename x.js", "\tline three",
    `${b} 9 4 1`, "author Bo", "author-time 50", "summary Old", "previous cccc x.js", "filename x.js", "\tline four",
  ].join("\n");
  const r = parseBlame(out);
  assert.deepEqual(r.lines, [a, a, UNCOMMITTED, b]);
  assert.equal(r.commits.get(a).author, "Ada");
  assert.equal(r.commits.get(a).mail, "ada@example.com");
  assert.equal(r.commits.get(UNCOMMITTED).uncommitted, true);
  assert.equal(r.commits.get(b).summary, "Old");
}

{
  const log = "\x1eabc\x1fa\x1fAda\x1fada@x\x1f100\x1fFix it\n\nsrc/new.js\n\x1edef\x1fd\x1fBo\x1fbo@x\x1f50\x1fStart\n\nsrc/old.js\n";
  const r = parseLog(log);
  assert.equal(r.length, 2);
  assert.equal(r[0].subject, "Fix it");
  assert.equal(r[0].path, "src/new.js");
  assert.equal(r[1].path, "src/old.js");
}

{
  const text = "keep\n<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> feature\nafter\n<<<<<<< HEAD\na\n||||||| base\nb\n=======\nc\n>>>>>>> f\n";
  const c = findConflicts(text);
  assert.equal(c.length, 2);
  assert.deepEqual(c[0].ours, ["mine"]);
  assert.deepEqual(c[0].theirs, ["theirs"]);
  assert.equal(c[0].theirsLabel, "feature");
  assert.equal(c[0].line, 2);
  assert.deepEqual(c[1].base, ["b"]);
  assert.equal(resolveConflict(text, c[0], "ours"), text.replace("<<<<<<< HEAD\nmine\n=======\ntheirs\n>>>>>>> feature\n", "mine\n"));
  assert.ok(resolveConflict(text, c[0], "both").startsWith("keep\nmine\ntheirs\nafter\n"));
  const last = resolveConflict(text, c[1], "theirs");
  assert.ok(last.endsWith("after\nc\n"));
  // Resolving at the very end of a file without a final newline.
  const tail = "x\n<<<<<<< a\n1\n=======\n2\n>>>>>>> b";
  assert.equal(resolveConflict(tail, findConflicts(tail)[0], "theirs"), "x\n2");
}

{
  assert.deepEqual(innerChange("const a = 1;", "const a = 2;"), { a: [10, 11], b: [10, 11] });
  assert.equal(innerChange("abc", "xyz"), null);
  assert.deepEqual(innerChange("foo()", "foo(bar)"), { a: [4, 4], b: [4, 7] });
}

{
  const d = "@@ -3,0 +4,2 @@\n+a\n+b\n@@ -10 +12 @@\n-x\n+y\n@@ -20,2 +21,0 @@\n-p\n-q\n";
  assert.deepEqual(changedLines(d), [{ start: 4, count: 2, kind: "add" }, { start: 12, count: 1, kind: "mod" }, { start: 21, count: 0, kind: "del" }]);
}

{
  const t = "ab\ncd\nef";
  assert.equal(offsetOf(t, 1), 0);
  assert.equal(offsetOf(t, 2, 2), 4);
  assert.equal(offsetOf(t, 3, 99), 8);
  assert.equal(lineAt(t, 0), 1);
  assert.equal(lineAt(t, 4), 2);
  assert.equal(lineAt(t, 8), 3);
}

{
  const r = ownLines(["samples: 8,", "bounces: 3,", "gamma: 2.2,", 'denoise: "fast",'], ["samples: 16,", "bounces: 3,", "gamma: 2.2,", "denoise: true,"]);
  assert.deepEqual(r.a, [true, false, false, true]);
  assert.deepEqual(r.b, [true, false, false, true]);
  assert.deepEqual(ownLines([], ["x"]), { a: [], b: [true] });
}

console.log("gitparse.test.mjs: ok");

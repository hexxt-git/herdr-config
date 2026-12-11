// Pure Git parsing for the viewer's Diff, Blame, History and Merge views: no herdr imports, so
// gitparse.test.mjs runs it under node.

export const UNCOMMITTED = "0000000000000000000000000000000000000000";

// `git blame --porcelain`: which commit wrote each line. lines[i] is the sha for line i + 1.
export function parseBlame(stdout) {
  const commits = new Map(), lines = [];
  const rows = stdout.split("\n");
  let current = null;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.startsWith("\t")) { if (current) lines[current.final - 1] = current.sha; continue; }
    const head = /^([0-9a-f]{40}) (\d+) (\d+)(?: (\d+))?$/.exec(row);
    if (head) {
      const sha = head[1];
      if (!commits.has(sha)) commits.set(sha, { sha, author: "", mail: "", time: 0, summary: "", uncommitted: sha === UNCOMMITTED });
      current = { sha, final: Number(head[3]) };
      continue;
    }
    if (!current) continue;
    const c = commits.get(current.sha), sp = row.indexOf(" ");
    const key = sp < 0 ? row : row.slice(0, sp), value = sp < 0 ? "" : row.slice(sp + 1);
    if (key === "author") c.author = value;
    else if (key === "author-mail") c.mail = value.replace(/^<|>$/g, "");
    else if (key === "author-time") c.time = Number(value);
    else if (key === "summary") c.summary = value;
    else if (key === "previous") c.previous = value.split(" ")[0];
  }
  return { commits, lines };
}

// `git log --format=%x1e%H%x1f%h%x1f%an%x1f%ae%x1f%at%x1f%s --name-only`: commits, each with the path the file had.
export function parseLog(stdout) {
  return stdout.split("\x1e").filter(s => s.trim()).map(block => {
    const [head, ...rest] = block.split("\n");
    const [sha, short, author, mail, time, subject] = head.split("\x1f");
    const path = rest.map(s => s.trim()).filter(Boolean).pop() ?? null;
    return { sha, short, author, mail, time: Number(time) || 0, subject: subject ?? "", path };
  });
}

// Conflict blocks in a file: <<<<<<< ours, ||||||| base (diff3), =======, >>>>>>> theirs.
// Offsets are UTF-16 indexes into the text; `start`/`end` cover the whole block including its last newline.
export function findConflicts(text) {
  const out = [];
  const lines = text.split("\n");
  let offset = 0, block = null, line = 1;
  const starts = [];
  for (const l of lines) { starts.push(offset); offset += l.length + 1; }
  for (let i = 0; i < lines.length; i++, line++) {
    const l = lines[i];
    if (l.startsWith("<<<<<<<") && !block) { block = { start: starts[i], line, oursLabel: l.slice(7).trim(), ours: [], base: null, theirs: [], at: "ours" }; continue; }
    if (!block) continue;
    if (l.startsWith("|||||||") && block.at === "ours") { block.at = "base"; block.base = []; block.baseLabel = l.slice(7).trim(); continue; }
    if (l.startsWith("=======") && (block.at === "ours" || block.at === "base")) { block.at = "theirs"; continue; }
    if (l.startsWith(">>>>>>>") && block.at === "theirs") {
      block.theirsLabel = l.slice(7).trim();
      block.end = i + 1 < lines.length ? starts[i + 1] : text.length;
      block.endLine = line;
      delete block.at;
      out.push(block);
      block = null;
      continue;
    }
    block[block.at].push(l);
  }
  return out;
}

// The text with one conflict replaced by the chosen side: "ours", "theirs", "both" or "base".
export function resolveConflict(text, block, choice) {
  const pick = choice === "ours" ? block.ours : choice === "theirs" ? block.theirs : choice === "base" ? block.base ?? [] : [...block.ours, ...block.theirs];
  const endsWithNewline = block.end <= text.length && text[block.end - 1] === "\n";
  const body = pick.join("\n") + (pick.length && endsWithNewline ? "\n" : "");
  return text.slice(0, block.start) + body + text.slice(block.end);
}

// A patch with one file's headers and just one of its hunks, for `git apply`.
export function hunkPatch(fileHeader, hunk) {
  return [...fileHeader, ...hunk, ""].join("\n");
}

// Which lines of two sides are their own: true where a line isn't part of the longest run the two share
// (an LCS over lines, fine for conflict-sized blocks).
export function ownLines(a, b) {
  const n = a.length, m = b.length;
  if (n * m > 250000) return { a: a.map(() => true), b: b.map(() => true) };
  const dp = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--)
    dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const ownA = a.map(() => true), ownB = b.map(() => true);
  for (let i = 0, j = 0; i < n && j < m;) {
    if (a[i] === b[j]) { ownA[i++] = false; ownB[j++] = false; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return { a: ownA, b: ownB };
}

// What changed inside a line pair: the middle between their common start and end.
export function innerChange(a, b) {
  let s = 0;
  const max = Math.min(a.length, b.length);
  while (s < max && a[s] === b[s]) s++;
  let e = 0;
  while (e < max - s && a[a.length - 1 - e] === b[b.length - 1 - e]) e++;
  // Nothing in common: the whole line changed and marking it adds nothing.
  if (s === 0 && e === 0) return null;
  return { a: [s, a.length - e], b: [s, b.length - e] };
}

// Line numbers where a file differs from what it's compared with, from `git diff -U0`:
// [{ start, count, kind: "add" | "del" | "mod" }] on the new side.
export function changedLines(diff) {
  const out = [];
  for (const m of diff.matchAll(/^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/gm)) {
    const oldCount = m[1] === undefined ? 1 : Number(m[1]), start = Number(m[2]), count = m[3] === undefined ? 1 : Number(m[3]);
    out.push({ start: count === 0 ? Math.max(1, start) : start, count, kind: oldCount === 0 ? "add" : count === 0 ? "del" : "mod" });
  }
  return out;
}

// The UTF-16 offset where 1-based `line` (and column) starts.
export function offsetOf(text, line, col = 1) {
  let at = 0;
  for (let l = 1; l < line; l++) {
    const next = text.indexOf("\n", at);
    if (next < 0) return text.length;
    at = next + 1;
  }
  const eol = text.indexOf("\n", at);
  return Math.min(at + Math.max(0, col - 1), eol < 0 ? text.length : eol);
}

// The 1-based line holding a UTF-16 offset.
export function lineAt(text, offset) {
  let n = 1;
  for (let i = text.indexOf("\n"); i >= 0 && i < offset; i = text.indexOf("\n", i + 1)) n++;
  return n;
}

export function relTime(seconds, now = Date.now() / 1000) {
  const s = Math.max(0, Math.round(now - seconds));
  if (s < 45) return "just now";
  const steps = [[3600, "minute", 60], [86400, "hour", 3600], [604800, "day", 86400], [2629800, "week", 604800], [31557600, "month", 2629800], [Infinity, "year", 31557600]];
  for (const [limit, unit, size] of steps) {
    if (s < limit) {
      const n = Math.max(1, Math.round(s / size));
      return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
    }
  }
  return "";
}

// Rows: { file } headers, { hunk, ref } separators, or { a, b } line pairs where each side is
// { n, text, kind: "del" | "add" | "ctx" } or null. Each file keeps its header lines and its hunks'
// raw lines, so one hunk can be turned back into a patch.
export function parseDiff(text) {
  const rows = [], files = [];
  let file = null, hunk = null, headed = false, a = 0, b = 0, oldLeft = 0, newLeft = 0, dels = [], adds = [];
  const flush = () => {
    const n = Math.max(dels.length, adds.length);
    for (let i = 0; i < n; i++) rows.push({ a: dels[i] ?? null, b: adds[i] ?? null });
    dels = []; adds = [];
  };
  const start = name => {
    flush();
    file = { name, adds: 0, dels: 0, header: [], hunks: [] };
    files.push(file);
    rows.push({ file });
    headed = false;
    hunk = null;
  };
  const strip = s => s.split("\t")[0].replace(/^"?[ab]\//, "").replace(/"$/, "");
  for (const line of text.split("\n")) {
    // Inside a hunk the header's counts say how many lines belong to it, whatever they start with.
    if (line.startsWith("diff --git ")) oldLeft = newLeft = 0;
    if (oldLeft > 0 || newLeft > 0) {
      const c = line[0] ?? " ";
      hunk.lines.push(line);
      if (c === "\\") continue;
      if (c === "-") { dels.push({ n: a++, text: line.slice(1), kind: "del" }); file.dels++; oldLeft--; continue; }
      if (c === "+") { adds.push({ n: b++, text: line.slice(1), kind: "add" }); file.adds++; newLeft--; continue; }
      flush();
      rows.push({ a: { n: a++, text: line.slice(1), kind: "ctx" }, b: { n: b++, text: line.slice(1), kind: "ctx" } });
      oldLeft--; newLeft--;
      continue;
    }
    if (line.startsWith("\\")) { hunk?.lines.push(line); continue; }
    flush();
    if (line.startsWith("diff --git ")) { start(/ "?b\/(.*?)"?$/.exec(line)?.[1] ?? ""); file.header.push(line); continue; }
    if (line.startsWith("--- ")) {
      if (!file || headed) start("");
      const name = strip(line.slice(4));
      if (name !== "/dev/null") file.name ||= name;
      file.header.push(line);
      continue;
    }
    if (line.startsWith("+++ ") && file) {
      const name = strip(line.slice(4));
      if (name !== "/dev/null") file.name = name;
      file.header.push(line);
      continue;
    }
    const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(line);
    if (h) {
      if (!file) start("");
      headed = true;
      a = Number(h[1]); b = Number(h[3]);
      oldLeft = h[2] === undefined ? 1 : Number(h[2]);
      newLeft = h[4] === undefined ? 1 : Number(h[4]);
      hunk = { header: line, lines: [], file, oldStart: a, newStart: b, index: file.hunks.length };
      file.hunks.push(hunk);
      rows.push({ hunk: h[5].trim(), ref: hunk });
      continue;
    }
    // Lines between "diff --git" and the first hunk: index, mode, rename and binary notes.
    if (file && !headed) {
      file.header.push(line);
      if (/^Binary files /.test(line)) file.binary = true;
      if (/^(new|deleted) file mode/.test(line)) file.how = line.startsWith("new") ? "new" : "deleted";
      if (/^rename from /.test(line)) file.from = line.slice(12);
    }
  }
  flush();
  return { rows, files };
}

// Pure Git helpers for the Files panel: no herdr imports, so git.test.mjs runs them under node.

// File names as Finder orders them: case ignored, digits by value (file2 before file10). QuickJS's
// localeCompare ignores its options, so this can't lean on { numeric, sensitivity }.
export function byName(a, b) {
  const x = a.toLowerCase().split(/(\d+)/), y = b.toLowerCase().split(/(\d+)/);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === y[i]) continue;
    if (i % 2) return Number(x[i]) - Number(y[i]) || x[i].length - y[i].length;
    return x[i] < y[i] ? -1 : 1;
  }
  return x.length - y.length || (a < b ? -1 : a > b ? 1 : 0);
}

// `git status --porcelain=v2 --branch -z --untracked-files=all --ignored=matching`.
// Entries: { path, orig?, x, y, kind: "tracked" | "untracked" | "ignored" | "conflict", submodule }.
// x and y are the index and worktree letters, "." when unchanged.
export function parseStatus(stdout) {
  const branch = { head: null, oid: null, upstream: null, ahead: 0, behind: 0 };
  const entries = [];
  const fields = stdout.split("\0");
  for (let i = 0; i < fields.length; i++) {
    const f = fields[i];
    if (!f) continue;
    if (f.startsWith("# ")) {
      const [key, ...rest] = f.slice(2).split(" ");
      const value = rest.join(" ");
      if (key === "branch.head") branch.head = value === "(detached)" ? null : value;
      else if (key === "branch.oid") branch.oid = value === "(initial)" ? null : value;
      else if (key === "branch.upstream") branch.upstream = value;
      else if (key === "branch.ab") {
        const m = /^\+(\d+) -(\d+)$/.exec(value);
        if (m) { branch.ahead = Number(m[1]); branch.behind = Number(m[2]); }
      }
      continue;
    }
    const type = f[0];
    if (type === "?") entries.push({ path: f.slice(2), x: ".", y: "?", kind: "untracked", submodule: false });
    else if (type === "!") {
      const path = f.slice(2), dir = path.endsWith("/");
      entries.push({ path: dir ? path.slice(0, -1) : path, dir, x: ".", y: "!", kind: "ignored", submodule: false });
    } else if (type === "1") {
      const p = f.split(" ");
      entries.push({ path: p.slice(8).join(" "), x: p[1][0], y: p[1][1], kind: "tracked", submodule: p[2][0] === "S" });
    } else if (type === "2") {
      const p = f.split(" ");
      // With -z a rename's old path is the next field.
      entries.push({ path: p.slice(9).join(" "), orig: fields[++i], x: p[1][0], y: p[1][1], kind: "tracked", submodule: p[2][0] === "S" });
    } else if (type === "u") {
      const p = f.split(" ");
      entries.push({ path: p.slice(10).join(" "), x: p[1][0], y: p[1][1], kind: "conflict", submodule: p[2][0] === "S" });
    }
  }
  return { branch, entries };
}

// What a letter means, VS Code's way: its badge and its colour.
const LETTER = {
  M: { badge: "M", tone: "modified" },
  T: { badge: "T", tone: "modified" },
  A: { badge: "A", tone: "added" },
  D: { badge: "D", tone: "deleted" },
  R: { badge: "R", tone: "renamed" },
  C: { badge: "C", tone: "added" },
};

// How the explorer shows one entry: the worktree's state when it has one, else the index's.
export function fileDecoration(e) {
  if (e.kind === "ignored") return { tone: "ignored", badge: null };
  if (e.kind === "conflict") return { tone: "conflict", badge: "!" };
  if (e.kind === "untracked") return { tone: "untracked", badge: "U" };
  const d = LETTER[e.y] ?? LETTER[e.x];
  if (!d) return null;
  return { ...d, tone: e.submodule ? "submodule" : d.tone, strike: d.tone === "deleted" };
}

// A folder takes the colour of its most urgent descendant.
export const TONE_RANK = { conflict: 6, modified: 5, submodule: 5, deleted: 4, added: 3, renamed: 3, untracked: 2 };

// Everything the tree needs, keyed by path relative to the repo root:
// files: path -> decoration; folders: path -> tone; ignored: exact ignored paths (files and folders).
export function decorations(entries) {
  const files = new Map(), folders = new Map(), ignored = new Set();
  for (const e of entries) {
    if (e.kind === "ignored") { ignored.add(e.path); continue; }
    const d = fileDecoration(e);
    if (!d) continue;
    files.set(e.path, d);
    const rank = TONE_RANK[d.tone] ?? 0;
    for (let at = e.path.lastIndexOf("/"); at > 0; at = e.path.lastIndexOf("/", at - 1)) {
      const dir = e.path.slice(0, at), had = folders.get(dir);
      if (had && (TONE_RANK[had] ?? 0) >= rank) continue;
      folders.set(dir, d.tone);
    }
  }
  return { files, folders, ignored };
}

// Source Control's groups. A tracked entry can be in both Staged and Changes.
// Each item: { path, orig?, letter, tone, strike }.
export function groups(entries) {
  const merge = [], staged = [], changes = [];
  for (const e of entries) {
    if (e.kind === "ignored") continue;
    if (e.kind === "conflict") { merge.push({ path: e.path, letter: "!", tone: "conflict", how: conflictHow(e.x + e.y) }); continue; }
    if (e.kind === "untracked") { changes.push({ path: e.path, letter: "U", tone: "untracked", untracked: true }); continue; }
    if (e.x !== ".") {
      const d = LETTER[e.x];
      if (d) staged.push({ path: e.path, orig: e.orig, letter: d.badge, tone: d.tone, strike: d.tone === "deleted" });
    }
    if (e.y !== ".") {
      const d = LETTER[e.y];
      if (d) changes.push({ path: e.path, letter: d.badge, tone: e.y === "A" ? "added" : d.tone, strike: d.tone === "deleted", intent: e.y === "A" });
    }
  }
  const byPath = (a, b) => a.path.localeCompare(b.path);
  return { merge: merge.sort(byPath), staged: staged.sort(byPath), changes: changes.sort(byPath) };
}

function conflictHow(xy) {
  return { DD: "both deleted", AU: "added by us", UD: "deleted by them", UA: "added by them", DU: "deleted by us", AA: "both added", UU: "both modified" }[xy] ?? "conflict";
}

// Paths in a tree of folders, for the Source Control tree view: [{ name, path, dir, children?, item? }].
// A folder with a single folder inside is compacted into one row ("src/lib"), as VS Code does.
export function pathTree(items) {
  const root = { children: new Map() };
  for (const item of items) {
    const parts = item.path.split("/");
    let node = root;
    parts.forEach((name, i) => {
      const path = parts.slice(0, i + 1).join("/");
      if (i === parts.length - 1) { node.children.set(`f:${name}`, { name, path, dir: false, item }); return; }
      let next = node.children.get(`d:${name}`);
      if (!next) { next = { name, path, dir: true, children: new Map() }; node.children.set(`d:${name}`, next); }
      node = next;
    });
  }
  const finish = node => {
    const kids = [...node.children.values()].map(child => {
      if (!child.dir) return child;
      let c = child;
      while (c.children.size === 1) {
        const only = [...c.children.values()][0];
        if (!only.dir) break;
        c = { ...only, name: `${c.name}/${only.name}` };
      }
      return { ...c, children: finish(c) };
    });
    return kids.sort((a, b) => Number(b.dir) - Number(a.dir) || byName(a.name, b.name));
  };
  return finish(root);
}

// "3 days ago", the way Git and VS Code say it.
// The short form lists use ("now", "5m", "3h", "2d", "3w", "4mo", "1y"); relTime's long one is for tooltips.
export function shortTime(seconds, now = Date.now() / 1000) {
  const s = Math.max(0, now - seconds);
  if (s < 60) return "now";
  const steps = [[3600, "m", 60], [86400, "h", 3600], [604800, "d", 86400], [2629800, "w", 604800], [31557600, "mo", 2629800], [Infinity, "y", 31557600]];
  for (const [limit, unit, size] of steps) if (s < limit) return `${Math.max(1, Math.floor(s / size))}${unit}`;
  return "";
}

export function relTime(seconds, now = Date.now() / 1000) {
  const s = Math.max(0, Math.round(now - seconds));
  const steps = [[60, "second"], [3600, "minute", 60], [86400, "hour", 3600], [604800, "day", 86400], [2629800, "week", 604800], [31557600, "month", 2629800], [Infinity, "year", 31557600]];
  if (s < 45) return "just now";
  for (const [limit, unit, size = 1] of steps) {
    if (s < limit) {
      const n = Math.max(1, Math.round(s / size));
      return `${n} ${unit}${n === 1 ? "" : "s"} ago`;
    }
  }
  return "";
}

// Quick Open's matcher: the query's characters in order, case-insensitively, preferring
// the file name, word starts and runs. Returns null for no match, else { score, positions }.
export function fuzzy(query, path) {
  const q = query.replace(/\s+/g, "").toLowerCase();
  if (!q) return { score: 0, positions: [] };
  const lower = path.toLowerCase();
  const nameAt = path.lastIndexOf("/") + 1;
  // Try matching inside the file name first, then across the whole path.
  const inName = match(q, lower, path, nameAt);
  const whole = match(q, lower, path, 0);
  if (!inName && !whole) return null;
  const best = inName && (!whole || inName.score + 40 >= whole.score) ? { ...inName, score: inName.score + 40 } : whole;
  // Shorter paths win ties.
  best.score -= path.length * 0.05;
  return best;
}

function match(q, lower, path, from) {
  const positions = [];
  let score = 0, prev = -2, at = from;
  for (const ch of q) {
    // Prefer a word start for this character if one comes before giving up on the run.
    let found = -1;
    for (let i = at; i < lower.length; i++) {
      if (lower[i] !== ch) continue;
      if (found < 0) found = i;
      if (i === prev + 1) { found = i; break; }
      if (wordStart(path, i)) { found = i; break; }
    }
    if (found < 0) return null;
    score += 1;
    if (found === prev + 1) score += 6;
    if (wordStart(path, found)) score += 8;
    if (found === from) score += 4;
    positions.push(found);
    prev = found;
    at = found + 1;
  }
  return { score, positions };
}

function wordStart(path, i) {
  if (i === 0) return true;
  const before = path[i - 1], ch = path[i];
  if ("/_-. ".includes(before)) return true;
  return before === before.toLowerCase() && ch !== ch.toLowerCase();
}

// ripgrep's --json stream: files with their matching lines, each with UTF-16 match ranges.
export function parseRipgrep(stdout, root) {
  const files = new Map();
  let matches = 0;
  for (const line of stdout.split("\n")) {
    if (!line.startsWith("{")) continue;
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (msg.type !== "match") continue;
    const d = msg.data, abs = d.path.text ?? null;
    if (!abs) continue;
    const text = (d.lines.text ?? "").replace(/\r?\n$/, "");
    const ranges = d.submatches.map(s => ({ start: utf16(d.lines.text, s.start), end: utf16(d.lines.text, s.end) }));
    let file = files.get(abs);
    if (!file) { file = { abs, rel: abs.startsWith(root + "/") ? abs.slice(root.length + 1) : abs, lines: [] }; files.set(abs, file); }
    file.lines.push({ line: d.line_number, text, ranges });
    matches += ranges.length;
  }
  return { files: [...files.values()], matches };
}

// ripgrep reports byte offsets into UTF-8; JavaScript strings count UTF-16 units.
function utf16(text, bytes) {
  if (!text) return 0;
  let b = 0, i = 0;
  while (i < text.length && b < bytes) {
    const c = text.codePointAt(i);
    b += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
    i += c >= 0x10000 ? 2 : 1;
  }
  return i;
}

// `git branch --format` lines with fields split by \x1f.
export function parseBranches(stdout) {
  return stdout.split("\n").filter(Boolean).map(line => {
    const [ref, name, upstream, track, head, date, subject] = line.split("\x1f");
    return { ref, name, upstream: upstream || null, track: track || "", current: head === "*", date: Number(date) || 0, subject: subject ?? "", remote: ref.startsWith("refs/remotes/") };
  }).filter(b => !(b.remote && b.name.endsWith("/HEAD")));
}

// `git stash list --format=%gd%x1f%ct%x1f%gs%x1f%H`.
export function parseStashes(stdout) {
  return stdout.split("\n").filter(Boolean).map(line => {
    const [ref, date, message, sha] = line.split("\x1f");
    return { ref, date: Number(date) || 0, message: message ?? "", sha: sha || ref };
  });
}

// The graph's `git log --decorate=full --format=%H%x1f%P%x1f%an%x1f%at%x1f%D%x1f%s%x1e` records. Refs come
// back as { name, kind: "branch" | "remote" | "tag" }.
export function parseGraphLog(stdout) {
  const ref = r => {
    r = r.trim().replace(/^HEAD -> /, "");
    if (r.startsWith("tag: refs/tags/")) return { name: r.slice(15), kind: "tag" };
    if (r.startsWith("refs/heads/")) return { name: r.slice(11), kind: "branch" };
    if (r.startsWith("refs/remotes/") && !r.endsWith("/HEAD")) return { name: r.slice(13), kind: "remote" };
    return null;
  };
  return stdout.split("\x1e").map(s => s.replace(/^\n/, "")).filter(Boolean).map(rec => {
    const [sha, parents, author, time, refs, subject] = rec.split("\x1f");
    return {
      sha, parents: (parents ?? "").split(" ").filter(Boolean), author: author ?? "", time: Number(time) || 0, subject: (subject ?? "").trim(),
      refs: (refs ?? "").split(", ").map(ref).filter(Boolean),
      head: /(^|, )HEAD( ->|$|,)/.test(refs ?? ""),
    };
  });
}

// Lanes for the commit graph, commits newest first in topological order. Each row gets its commit's lane
// (`col`), how many lanes it spans (`width`), and line segments in lane units: `from`/`to` lanes at `y` 0
// (row top), 0.5 (the commit) and 1 (row bottom), each with the lane that colours it.
export function graphLayout(commits) {
  let lanes = [];
  const free = () => { const i = lanes.indexOf(null); return i < 0 ? lanes.length : i; };
  return commits.map(c => {
    const segs = [];
    // A branch tip (nothing above leads to it) starts in a free lane, with no line coming in.
    let col = lanes.indexOf(c.sha);
    if (col < 0) col = free();
    // Lanes coming in from above: into the commit when they wait for it, straight through otherwise.
    lanes.forEach((s, i) => {
      if (s === null) return;
      if (s === c.sha) segs.push({ from: i, y1: 0, to: col, y2: 0.5, lane: i });
      else segs.push({ from: i, y1: 0, to: i, y2: 1, lane: i });
    });
    lanes = lanes.map(s => (s === c.sha ? null : s));
    // Out to the parents: the first stays in this lane, the others join a lane already waiting for them
    // or open a new one.
    c.parents.forEach((p, k) => {
      let at = lanes.indexOf(p);
      if (at < 0) {
        at = k === 0 && lanes[col] === null ? col : free();
        lanes[at] = p;
      }
      segs.push({ from: col, y1: 0.5, to: at, y2: 1, lane: k === 0 ? col : at });
    });
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();
    const width = Math.max(col + 1, lanes.length, ...segs.map(s => Math.max(s.from, s.to) + 1));
    return { col, width, segs };
  });
}

// Quick Open's "path:line:col" (or just ":line").
export function splitLine(query) {
  const m = /^(.*?)(?::(\d+))?(?::(\d+))?\s*$/.exec(query);
  return { text: m[1], line: m[2] ? Number(m[2]) : null, col: m[3] ? Number(m[3]) : null };
}

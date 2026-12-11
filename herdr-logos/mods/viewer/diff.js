// Unified diffs and patches, side by side: old on the left, new on the right, a header per file.
import { div, uniform_list } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { readTextFile, settings } from "herdr";
import { fmtBytes, chip, message, sep } from "./util.js";

// Rows: { file } headers, { hunk } separators, or { a, b } line pairs where each side is
// { n, text, kind: "del" | "add" | "ctx" } or null.
export function parseDiff(text) {
  const rows = [], files = [];
  let file = null, headed = false, a = 0, b = 0, oldLeft = 0, newLeft = 0, dels = [], adds = [];
  const flush = () => {
    const n = Math.max(dels.length, adds.length);
    for (let i = 0; i < n; i++) rows.push({ a: dels[i] ?? null, b: adds[i] ?? null });
    dels = []; adds = [];
  };
  const start = name => {
    flush();
    file = { name, adds: 0, dels: 0 };
    files.push(file);
    rows.push({ file });
    headed = false;
  };
  const strip = s => s.split("\t")[0].replace(/^[ab]\//, "");
  for (const line of text.split("\n")) {
    // Inside a hunk the header's counts say how many lines belong to it, whatever they start with.
    if (line.startsWith("diff --git ")) oldLeft = newLeft = 0;
    if (oldLeft > 0 || newLeft > 0) {
      const c = line[0] ?? " ";
      if (c === "\\") continue;
      if (c === "-") { dels.push({ n: a++, text: line.slice(1), kind: "del" }); file.dels++; oldLeft--; continue; }
      if (c === "+") { adds.push({ n: b++, text: line.slice(1), kind: "add" }); file.adds++; newLeft--; continue; }
      flush();
      rows.push({ a: { n: a++, text: line.slice(1), kind: "ctx" }, b: { n: b++, text: line.slice(1), kind: "ctx" } });
      oldLeft--; newLeft--;
      continue;
    }
    if (line.startsWith("\\")) continue;
    flush();
    if (line.startsWith("diff --git ")) { start(/ b\/(.*)$/.exec(line)?.[1] ?? ""); continue; }
    if (line.startsWith("--- ")) {
      if (!file || headed) start("");
      const name = strip(line.slice(4));
      if (name !== "/dev/null") file.name ||= name;
      continue;
    }
    if (line.startsWith("+++ ") && file) {
      const name = strip(line.slice(4));
      if (name !== "/dev/null") file.name = name;
      continue;
    }
    const h = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/.exec(line);
    if (h) {
      if (!file) start("");
      headed = true;
      a = Number(h[1]); b = Number(h[3]);
      oldLeft = h[2] === undefined ? 1 : Number(h[2]);
      newLeft = h[4] === undefined ? 1 : Number(h[4]);
      rows.push({ hunk: h[5].trim() });
    }
  }
  flush();
  return { rows, files };
}

const tint = (c, alpha) => `${c.slice(0, 7)}${alpha}`;

export class DiffKind {
  constructor(v) {
    this.v = v;
    this.split = localStorage.getItem("diff.split") !== "0";
  }

  async load(cx) {
    try {
      const text = await readTextFile(this.v.path, { on: this.v.on });
      if (text === null) throw new Error("This file is no longer available");
      this.bytes = text.length;
      const { rows, files } = parseDiff(text);
      if (!files.length) throw new Error("No changes found in this file");
      this.rows = rows;
      this.files = files;
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
  }

  side(t, s, w) {
    const bg = s?.kind === "del" ? t.ansi1 : s?.kind === "add" ? t.ansi2 : null;
    return h_flex().w(w).h_full().flex_none().overflow_hidden().items_center()
      .when(Boolean(bg), el => el.bg(tint(bg, "1f")))
      .child(div().w(44).flex_none().pr(8).text_right().text_color(t.dim).child(s ? String(s.n) : ""))
      .child(div().w(14).flex_none().text_color(bg ?? t.dim).child(s?.kind === "del" ? "−" : s?.kind === "add" ? "+" : ""))
      .child(div().flex_1().min_w(0).whitespace_nowrap().overflow_hidden().text_color(s ? t.foreground : t.dim).child(s?.text.replace(/\t/g, "    ") ?? ""));
  }

  // Unified view: the same rows, one column, deletions above additions.
  unified() {
    if (this.flat) return this.flat;
    const out = [];
    let dels = [], adds = [];
    const flush = () => { for (const d of dels) out.push({ one: d }); for (const a of adds) out.push({ one: a }); dels = []; adds = []; };
    for (const r of this.rows) {
      if (r.file || r.hunk !== undefined) { flush(); out.push(r); continue; }
      if (r.a?.kind === "ctx") { flush(); out.push({ one: r.a }); continue; }
      if (r.a) dels.push(r.a);
      if (r.b) adds.push(r.b);
    }
    flush();
    return (this.flat = out);
  }

  body(t) {
    if (this.error) return message(t, "Can't show this diff", this.error);
    if (!this.rows) return message(t, "Loading…");
    const s = settings(), rows = this.split ? this.rows : this.unified();
    const half = Math.floor((this.v.size.width - 1) / 2);
    const list = uniform_list("diff-rows", rows.length, i => String(i), range => {
      const out = [];
      for (let i = range.start; i < range.end; i++) {
        const r = rows[i];
        if (r.file) out.push(h_flex().h(22).w_full().px(12).gap(10).items_center().bg(t.raised).border_b(1).border_color(t.border)
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(r.file.name || "(unnamed)"))
          .child(div().text_color(t.ansi2).child(`+${r.file.adds}`))
          .child(div().text_color(t.ansi1).child(`−${r.file.dels}`)));
        else if (r.hunk !== undefined) out.push(h_flex().h(22).w_full().px(12).items_center().text_color(t.dim).child(r.hunk ? `⋯  ${r.hunk}` : "⋯"));
        else if (r.one) out.push(h_flex().h(22).w_full().child(this.side(t, r.one, this.v.size.width)));
        else out.push(h_flex().h(22).w_full()
          .child(this.side(t, r.a, half))
          .child(div().w(1).h_full().flex_none().bg(t.border))
          .child(this.side(t, r.b, half)));
      }
      return out;
    }).h(Math.max(0, this.v.size.height)).w_full();
    return div().relative().size_full().font_family(s.font_family).text_size(12.5)
      .child(list)
      .child(Scrollbar.vertical("diff-rows").absolute().top(0).left(0).right(0).bottom(0));
  }

  status(t) {
    const adds = this.files?.reduce((n, f) => n + f.adds, 0) ?? 0, dels = this.files?.reduce((n, f) => n + f.dels, 0) ?? 0;
    const left = [div().child("Diff")];
    if (this.files) left.push(div().child(`${this.files.length} file${this.files.length === 1 ? "" : "s"}`),
      h_flex().gap(6).child(div().text_color(t.ansi2).child(`+${adds}`)).child(div().text_color(t.ansi1).child(`−${dels}`)));
    if (this.bytes != null) left.push(div().child(fmtBytes(this.bytes)));
    const right = [
      h_flex().gap(2).items_center()
        .child(chip(t, "diff-split", "Side by side", cx => { this.split = true; localStorage.setItem("diff.split", "1"); cx.notify(); }, this.split))
        .child(chip(t, "diff-unified", "Unified", cx => { this.split = false; localStorage.setItem("diff.split", "0"); cx.notify(); }, !this.split)),
      sep(t),
      chip(t, "diff-text", "Edit as text", cx => this.v.switchKind("text", cx)),
      sep(t),
    ];
    return { left, right };
  }
}

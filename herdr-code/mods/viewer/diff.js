// Unified diffs, side by side or in one column: a header per file, hunks with their own actions
// (stage, unstage, revert) when the diff comes from Git, and the changed part of each line marked.
import { div } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, v_virtual_list } from "gpui-base";
import { readTextFile, settings } from "herdr";
import { fmtBytes, chip, toggle, message, sep, pref, setPref } from "./util.js";
import { innerChange, parseDiff } from "./gitparse.js";
import { highlightLines, grammarFor } from "./syntax.js";
export { parseDiff };

const tint = (c, alpha) => `${c.slice(0, 7)}${alpha}`;
const untab = s => s.replace(/\t/g, "    ");

// Draws parsed rows. `actions(hunk)` gives a hunk's buttons: [{ id, label, run(cx) }].
// Long lines wrap by default; with wrapping off the diff scrolls sideways instead.
// `scroll` (a ScrollHandle made by the owner) lets step() bring the next or previous hunk into view.
export class DiffView {
  // `path` names the language when a diff has no file header of its own.
  constructor({ rows, files }, { split = true, actions = null, header = true, wrap = wrapPreference(), scroll = null, vscroll = null, path = null } = {}) {
    this.vscroll = vscroll;
    this.path = path;
    this.rows = rows;
    this.files = files;
    this.split = split;
    this.actions = actions;
    this.header = header;
    this.wrap = wrap;
    this.scroll = scroll;
    this.flat = null;
    this.pairs = new Map();
    this.hunkAt = -1;
  }

  // Unified view: the same rows, one column, deletions above additions.
  unified() {
    if (this.flat) return this.flat;
    const out = [];
    let dels = [], adds = [];
    const flush = () => {
      // Pairs up a run's lines so each knows its counterpart for the inner change.
      dels.forEach((d, i) => { if (adds[i]) { this.pairs.set(d, adds[i]); this.pairs.set(adds[i], d); } });
      for (const d of dels) out.push({ one: d }); for (const a of adds) out.push({ one: a }); dels = []; adds = [];
    };
    for (const r of this.rows) {
      if (r.file || r.hunk !== undefined) { flush(); if (r.hunk !== undefined || this.header) out.push(r); continue; }
      if (r.a?.kind === "ctx") { flush(); out.push({ one: r.a }); continue; }
      if (r.a) dels.push(r.a);
      if (r.b) adds.push(r.b);
    }
    flush();
    return (this.flat = out);
  }

  // Syntax colours per line object. Each file's old side and new side are tokenized as one text, in
  // order, so the shown lines of a hunk read as code (a hunk starting inside a comment can't know it).
  colorize(t) {
    const key = `${t.ansi5}${t.ansi2}${t.dim}`;
    if (this.colorKey === key) return;
    this.colorKey = key;
    this.colored = new Map();
    let lang = null, old = [], now = [];
    const flush = () => {
      for (const side of [old, now]) {
        const lines = lang && side.length ? highlightLines(side.map(s => s.text).join("\n"), lang, t) : null;
        if (lines) side.forEach((s, i) => this.colored.set(s, lines[i] ?? []));
      }
      old = []; now = [];
    };
    for (const r of this.rows) {
      if (r.file) { flush(); lang = grammarFor(r.file.name || this.path); continue; }
      if (r.a) old.push(r.a);
      if (r.b) now.push(r.b);
    }
    flush();
  }

  // A line's coloured pieces, with `range` (UTF-16 offsets) given a background.
  pieces(t, s, range, bg) {
    const parts = this.colored?.get(s) ?? [{ text: s.text, color: null }];
    const out = [];
    let at = 0;
    for (const p of parts) {
      const end = at + p.text.length;
      const cuts = range ? [at, ...[range[0], range[1]].filter(c => c > at && c < end), end] : [at, end];
      for (let i = 0; i < cuts.length - 1; i++) {
        const piece = p.text.slice(cuts[i] - at, cuts[i + 1] - at);
        const marked = range && cuts[i] >= range[0] && cuts[i + 1] <= range[1];
        out.push(div().flex_none().text_color(p.color ?? t.foreground).when(marked, el => el.bg(bg)).child(untab(piece)));
      }
      at = end;
    }
    return out;
  }

  shown() {
    return this.split ? this.rows.filter(r => this.header || !r.file) : this.unified();
  }

  metrics() {
    const size = Math.min(13, settings().font_size ?? 13);
    return { size, row: Math.ceil(size * 1.65), cw: size * 0.6, gutter: 58 };
  }

  // The longest line, for the width of the sideways-scrolling view.
  longest() {
    if (this.longestCols !== undefined) return this.longestCols;
    let n = 0;
    for (const r of this.rows) for (const s of [r.a, r.b]) if (s) n = Math.max(n, untab(s.text).length);
    return (this.longestCols = Math.min(n, 2000));
  }

  // A line's text with the changed part marked, when its counterpart shares a start or an end.
  // A wrapped line too long for its column is drawn plain: marked pieces can't flow across lines.
  text(t, s, other, cols) {
    const plain = untab(s.text) || " ";
    // Pieces can't flow onto a second line, so a line that has to wrap is drawn as plain text.
    if (s.text.length > 2000 || (this.wrap && plain.length > cols)) return div().flex_1().min_w(0).pr(12).text_color(t.foreground).child(plain);
    let range = null;
    if (other && s.kind !== "ctx") {
      const change = s.kind === "del" ? innerChange(s.text, other.text) : innerChange(other.text, s.text);
      range = change && (s.kind === "del" ? change.a : change.b);
      if (range && range[1] <= range[0]) range = null;
    }
    if (!s.text) return div().flex_1().child(" ");
    return h_flex().flex_1().min_w(0).pr(12).whitespace_nowrap()
      .children(this.pieces(t, s, range, tint(s.kind === "del" ? t.ansi1 : t.ansi2, "48")));
  }

  side(t, s, w, other, m) {
    const bg = s?.kind === "del" ? t.ansi1 : s?.kind === "add" ? t.ansi2 : null;
    const cols = Math.max(8, Math.floor((w - m.gutter - 12) / m.cw));
    return h_flex().w(w).flex_none().self_stretch().items_start().py(Math.floor((m.row - m.size * 1.25) / 2)).overflow_hidden()
      .when(Boolean(bg), el => el.bg(tint(bg, "1c")))
      .when(!s, el => el.bg(tint(t.foreground, "05")))
      .child(div().w(44).flex_none().pr(8).text_right().text_color(t.dim).child(s ? String(s.n) : ""))
      .child(div().w(14).flex_none().text_color(bg ?? t.dim).child(s?.kind === "del" ? "−" : s?.kind === "add" ? "+" : ""))
      .child(s ? this.text(t, s, other, cols).text_color(t.foreground) : div().flex_1());
  }

  hunkRow(t, r, live, m, width) {
    const actions = live && r.ref && this.actions ? this.actions(r.ref) : [];
    return h_flex().h(m.row + 4).w(width).flex_none().px(12).gap(6).items_center().bg(tint(t.foreground, "0a")).text_color(t.dim)
      .child(div().flex_1().min_w(0).truncate().child(`@@ ${r.ref ? `-${r.ref.oldStart} +${r.ref.newStart}` : ""} @@ ${r.hunk}`))
      .children(actions.map(a => h_flex().id(a.id).h(18).px(7).flex_none().items_center().rounded(5).cursor_pointer()
        .font_family(settings().ui_font ?? "Geist").text_size(11).text_color(t.muted)
        .hover(s => s.bg(t.hover).text_color(t.foreground))
        .tooltip(a.tooltip ?? a.label)
        .on_click((_e, cx) => a.run(cx)).child(a.label)));
  }

  row(t, r, width, live, m) {
    const half = Math.floor((width - 1) / 2);
    // Rows keep at least the line height; a wrapped line makes its row taller.
    const line = el => this.wrap ? el.min_h(m.row) : el.h(m.row);
    if (r.file) return h_flex().h(m.row + 4).w(width).flex_none().px(12).gap(10).items_center().bg(t.raised)
      .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(r.file.name || "(unnamed)"))
      .child(div().text_color(t.ansi2).child(`+${r.file.adds}`))
      .child(div().text_color(t.ansi1).child(`−${r.file.dels}`));
    if (r.hunk !== undefined) return this.hunkRow(t, r, live, m, width);
    if (r.one) return line(h_flex().w(width).flex_none()).child(this.side(t, r.one, width, this.pairs.get(r.one), m));
    const pair = r.a?.kind === "del" && r.b?.kind === "add";
    return line(h_flex().w(width).flex_none())
      .child(this.side(t, r.a, half, pair ? r.b : null, m))
      .child(div().w(1).flex_none().self_stretch().bg(t.border))
      .child(this.side(t, r.b, half, pair ? r.a : null, m));
  }

  // Moves to the next or previous hunk (dir 1 or -1), wrapping around.
  step(dir) {
    const rows = this.shown(), at = rows.map((r, i) => r.hunk !== undefined ? i : -1).filter(i => i >= 0);
    const handle = this.long ? this.vscroll : this.scroll;
    if (!at.length || !handle) return;
    const pos = at.indexOf(this.hunkAt);
    this.hunkAt = at[pos < 0 ? (dir > 0 ? 0 : at.length - 1) : (pos + dir + at.length) % at.length];
    handle.scroll_to_item(this.hunkAt);
  }

  // The hunk last stepped to, for actions drawn outside the list (long diffs).
  currentHunk() {
    return this.shown()[this.hunkAt]?.ref ?? null;
  }

  // Up to a few thousand rows draw as a plain list, where hunk buttons can take clicks; virtual-list
  // rows can't hold handlers, so in longer diffs the stepped-to hunk's buttons go to the status bar.
  body(t, size) {
    const s = settings(), m = this.metrics(), rows = this.shown();
    this.colorize(t);
    const plain = rows.length <= 1500;
    const wrap = this.wrap && plain;
    const columns = this.split ? 2 : 1;
    const width = wrap ? size.width : Math.max(size.width, columns * (this.longest() * m.cw + m.gutter + 24) + columns - 1);
    const frame = div().relative().size_full().font_family(s.font_family).text_size(m.size);
    const list = plain
      ? v_flex().id("diff-rows").size_full().overflow_y_scroll().when(Boolean(this.scroll), el => el.track_scroll(this.scroll))
        .children(rows.map(r => this.row(t, r, width, true, m)))
      : v_virtual_list("diff-rows", rows.length, rows.map(r => r.file || r.hunk !== undefined ? m.row + 4 : m.row), i => String(i),
        range => rows.slice(range.start, range.end).map(r => this.row(t, r, width, false, m)))
        .when(Boolean(this.vscroll), el => el.track_scroll(this.vscroll))
        .h(Math.max(0, size.height)).w(width);
    this.long = !plain;
    const body = wrap ? div().absolute().inset_0().child(list)
      : div().id("diff-x").absolute().inset_0().overflow_x_scroll().child(div().w(width).h_full().child(list));
    return frame.child(body).child(Scrollbar.vertical("diff-rows").absolute().inset_0());
  }

  totals() {
    return { adds: this.files.reduce((n, f) => n + f.adds, 0), dels: this.files.reduce((n, f) => n + f.dels, 0) };
  }

  layoutChips(t, onChange) {
    return h_flex().gap(2).items_center()
      .child(toggle(t, "diff-wrap", "mods/viewer/wrap.svg", "Word wrap", this.wrap, cx => { this.wrap = !this.wrap; setPref("diff.wrap", this.wrap); onChange?.(); cx.notify(); }))
      .child(sep(t).mx(4))
      .child(chip(t, "diff-split", "Side by side", cx => { this.split = true; setPref("diff.split", true); onChange?.(); cx.notify(); }, this.split))
      .child(chip(t, "diff-unified", "Unified", cx => { this.split = false; setPref("diff.split", false); onChange?.(); cx.notify(); }, !this.split));
  }
}

export const splitPreference = () => pref("diff.split", true);
export const wrapPreference = () => pref("diff.wrap", true);

// A .diff or .patch file.
export class DiffKind {
  constructor(v) {
    this.v = v;
  }

  async load(cx) {
    try {
      const text = await readTextFile(this.v.path, { on: this.v.on });
      if (text === null) throw new Error("This file is no longer available");
      this.bytes = text.length;
      const parsed = parseDiff(text);
      if (!parsed.files.length) throw new Error("No changes found in this file");
      this.view = new DiffView(parsed, { split: splitPreference() });
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
  }

  body(t) {
    if (this.error) return message(t, "Can't show this diff", this.error);
    if (!this.view) return message(t, "Loading…");
    return this.view.body(t, this.v.size);
  }

  status(t) {
    const left = [div().child("Diff")];
    if (this.view) {
      const { adds, dels } = this.view.totals(), n = this.view.files.length;
      left.push(div().child(`${n} file${n === 1 ? "" : "s"}`),
        h_flex().gap(6).child(div().text_color(t.ansi2).child(`+${adds}`)).child(div().text_color(t.ansi1).child(`−${dels}`)));
    }
    if (this.bytes != null) left.push(div().child(fmtBytes(this.bytes)));
    const right = [];
    if (this.view) right.push(this.view.layoutChips(t), sep(t));
    right.push(chip(t, "diff-text", "Edit as text", cx => this.v.switchKind("text", cx)), sep(t));
    return { left, right };
  }
}

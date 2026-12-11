import { div, svg, uniform_list } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, InputState, Input } from "gpui-base";
import { exec, readTextFile, writeTextFile, notify, settings } from "herdr";
import { extOf, baseName, fmtBytes, chip, message, sep, markDirty, pin, unsaved, searchBox } from "./util.js";

const READ = 8 * 1024 * 1024, MAX_ROWS = 200000, ROW = 26, NUM = 52;

// Rainbow CSV: every column keeps its own color, cycling through the theme's palette.
const rainbow = t => [t.foreground, t.ansi4, t.ansi2, t.ansi3, t.ansi5, t.ansi6, t.ansi1, t.ansi12, t.ansi10, t.ansi13];
const DELIMS = { ",": "comma", ";": "semicolon", "\t": "tab", "|": "pipe" };

function sniff(text) {
  const line = text.slice(0, text.indexOf("\n") >>> 0 || 4096);
  let best = ",", most = 0;
  for (const d of Object.keys(DELIMS)) {
    const n = line.split(d).length - 1;
    if (n > most) { most = n; best = d; }
  }
  return best;
}

// `pause` is awaited every 2000 rows: one long synchronous run gets the script stopped.
async function parse(text, d, max, pause = async () => {}) {
  const rows = [], n = text.length;
  let row = [], i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const stop = c => c === d || c === "\n" || c === "\r";
  while (i < n && rows.length < max) {
    if (rows.length % 2000 === 1999 && !row.length) await pause();
    let field;
    if (text[i] === '"') {
      let j = i + 1;
      field = "";
      for (;;) {
        const k = text.indexOf('"', j);
        if (k < 0) { field += text.slice(j); i = n; break; }
        field += text.slice(j, k);
        if (text[k + 1] === '"') { field += '"'; j = k + 2; } else { i = k + 1; break; }
      }
      while (i < n && !stop(text[i])) field += text[i++];
    } else {
      let j = i;
      while (j < n && !stop(text[j])) j++;
      field = text.slice(i, j);
      i = j;
    }
    row.push(field);
    if (i >= n) { rows.push(row); break; }
    if (text[i] === d) {
      i++;
      if (i >= n) { row.push(""); rows.push(row); }
      continue;
    }
    if (text[i] === "\r" && text[i + 1] === "\n") i++;
    i++;
    rows.push(row);
    row = [];
  }
  while (rows.length && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === "") rows.pop();
  return rows;
}

const isNum = s => s !== "" && !Number.isNaN(Number(s.replace(/[,_\s%$€£]/g, "")));
const toNum = s => Number(s.replace(/[,_\s%$€£]/g, ""));
const fmtNum = n => Number.isInteger(n) ? n.toLocaleString() : n.toLocaleString(undefined, { maximumFractionDigits: 2 });

// Back to text: a field is quoted only when it has to be. Keeps the file's BOM, line ending and final
// newline, and leaves out the "Column N" names the view adds to a short header.
function serialize(header, rows, d, f) {
  const field = s => /["\r\n]/.test(s) || s.includes(d) || /^\s|\s$/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  const trimmed = (r, i) => {
    const orig = f.padded.get(i);
    if (orig === undefined) return r;
    let end = r.length;
    while (end > orig && (r[end - 1] ?? "") === "") end--;
    return r.slice(0, end);
  };
  const lines = [header.slice(0, f.headerLen), ...rows.map(trimmed)].map(r => r.map(v => field(v ?? "")).join(d));
  return (f.bom ? "﻿" : "") + lines.join(f.eol) + (f.finalEol ? f.eol : "");
}

export class CsvKind {
  constructor(v) {
    this.v = v;
    this.sort = null;
    this.query = "";
    this.filter = InputState.new({ placeholder: "Filter rows" });
    this.filter.on("change", (_e, cx) => {
      this.query = this.filter.value().trim().toLowerCase();
      this.reorder();
      cx.notify();
    });
  }

  close() {
    this.filter.release();
    this.edit?.state.release();
    markDirty(this.v.path, false);
  }

  // ---- selection, copying, stats ----

  select(i, c, cx) {
    this.sel = { i: Math.max(0, Math.min(this.order.length - 1, i)), c: Math.max(0, Math.min(this.header.length - 1, c)) };
    cx.notify();
  }

  selected() {
    if (!this.sel || !this.order.length) return null;
    const r = this.order[this.sel.i];
    return r === undefined ? null : { r, c: this.sel.c, value: this.rows[r][this.sel.c] ?? "" };
  }

  copy(text, what) {
    exec("sh", ["-c", 'printf %s "$1" | pbcopy', "copy", text]).then(() => notify({ title: `${what} copied`, timeout: 1200 })).catch(() => {});
  }

  // Sum, average and range for a numeric column; distinct and empty counts for any column.
  // Over the rows shown, so a filter narrows them.
  stats(c) {
    const key = `${c}|${this.order.length}|${this.query}|${this.version ?? 0}`;
    if (this.statsKey === key) return this.statsCache;
    const vals = this.order.map(i => this.rows[i][c] ?? "");
    const filled = vals.filter(v => v !== "");
    const out = { distinct: new Set(filled).size, empty: vals.length - filled.length };
    if (this.numeric[c]) {
      const nums = filled.filter(isNum).map(toNum);
      if (nums.length) {
        out.sum = nums.reduce((a, b) => a + b, 0);
        out.avg = out.sum / nums.length;
        out.min = Math.min(...nums);
        out.max = Math.max(...nums);
      }
    }
    this.statsKey = key;
    return (this.statsCache = out);
  }

  // ---- editing (double-click a cell, Enter keeps, Escape drops, ⌘S saves the file) ----

  startEdit(i, c, cx) {
    if (this.readonly) return notify({ title: "This table is read-only", body: this.readonly, timeout: 2500 });
    if (this.truncated || this.v.on) return notify({ title: "This table is read-only here", body: this.truncated ? "Only part of it is loaded." : "It's on another machine.", timeout: 2500 });
    this.commitEdit(cx);
    const r = this.order[i];
    const state = InputState.new({ value: this.rows[r][c] ?? "" });
    state.on("submit", (_e, cx) => this.commitEdit(cx));
    state.on("blur", (_e, cx) => this.commitEdit(cx));
    this.edit = { r, c, state };
    this.select(i, c, cx);
    state.focus();
  }

  commitEdit(cx, keep = true) {
    const e = this.edit;
    if (!e) return;
    this.edit = null;
    const value = e.state.value();
    e.state.release();
    if (keep && value !== (this.rows[e.r][e.c] ?? "")) {
      this.undos ??= [];
      this.undos.push({ r: e.r, c: e.c, before: this.rows[e.r][e.c] ?? "", after: value });
      if (this.undos.length > 500) this.undos.shift();
      this.redos = [];
      this.setCell(e.r, e.c, value);
    }
    this.v.focus.focus();
    cx.notify();
  }

  serialize() {
    return serialize(this.header, this.rows, this.delim, this.shape);
  }

  setCell(r, c, value) {
    if (this.rows[r].length <= c && !this.shape.padded.has(r)) this.shape.padded.set(r, this.rows[r].length);
    while (this.rows[r].length <= c) this.rows[r].push("");
    this.rows[r][c] = value;
    this.hay = null;
    this.version = (this.version ?? 0) + 1;
    const dirty = this.serialize() !== this.clean;
    if (dirty !== Boolean(this.dirty)) {
      this.dirty = dirty;
      markDirty(this.v.path, dirty);
      if (dirty) pin(this.v.path);
    }
  }

  // Undoes or redoes one cell edit and selects that cell.
  undo(cx, redo = false) {
    const from = (redo ? this.redos : this.undos) ?? [], to = redo ? (this.undos ??= []) : (this.redos ??= []);
    const step = from.pop();
    if (!step) return;
    to.push(step);
    this.setCell(step.r, step.c, redo ? step.after : step.before);
    const i = this.order.indexOf(step.r);
    if (i >= 0) this.select(i, step.c, cx);
    cx.notify();
  }

  save(cx) {
    if (!this.dirty || this.saving) return;
    this.saving = true;
    const text = this.serialize();
    cx.spawn(async cx => {
      try {
        await writeTextFile(this.v.path, text, this.saved);
        this.saved = this.clean = text;
        this.dirty = false;
        markDirty(this.v.path, false);
      } catch (e) {
        notify({ title: `Couldn't save ${baseName(this.v.path)}`, body: String(e?.message ?? e), level: "error" });
      } finally {
        this.saving = false;
        cx.notify();
      }
    });
  }

  command(c, cx) {
    if (c === "save") this.save(cx);
  }

  // ---- column widths ----

  fitWidth(c) {
    const sample = this.rows.slice(0, 300);
    const longest = Math.max(this.header[c].length + 3, ...sample.map(r => (r[c] ?? "").split("\n")[0].length));
    return Math.max(64, Math.min(340, Math.round(longest * 7.7 + 24)));
  }

  async load(cx) {
    const { path, on } = this.v;
    try {
      const st = await exec("stat", ["-f", "%z", path], { on }).catch(() => null);
      this.bytes = st?.code === 0 ? Number(st.stdout.trim()) : null;
      const text = this.bytes > 1024 * 1024 || this.bytes === null
        ? (await exec("head", ["-c", String(READ), path], { on, timeout: 60000 })).stdout
        : await readTextFile(path, { on });
      if (text === null) throw new Error("This file is no longer available");
      this.saved = text;
      this.delim = extOf(path) === "tsv" ? "\t" : sniff(text);
      this.shape = { bom: text.charCodeAt(0) === 0xfeff, eol: text.includes("\r\n") ? "\r\n" : "\n", finalEol: /\n$/.test(text), headerLen: 0, padded: new Map() };
      const rows = await parse(text, this.delim, MAX_ROWS + 1, () => cx.sleep(1));
      this.truncated = this.bytes > READ || rows.length > MAX_ROWS;
      this.setRows(rows);
      this.clean = this.serialize();
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
  }

  // rows[0] is the header.
  setRows(rows) {
    this.header = rows.shift() ?? [];
    if (this.shape) this.shape.headerLen = this.header.length;
    this.rows = rows;
    this.undos = [];
    this.redos = [];
    const cols = Math.max(this.header.length, ...rows.slice(0, 500).map(r => r.length));
    while (this.header.length < cols) this.header.push(`Column ${this.header.length + 1}`);
    const sample = rows.slice(0, 1000);
    this.numeric = this.header.map((_, c) => {
      const vals = sample.map(r => r[c] ?? "").filter(Boolean);
      return vals.length > 0 && vals.filter(isNum).length / vals.length > 0.9;
    });
    this.widths = this.header.map((_, c) => this.fitWidth(c));
    this.reorder();
  }

  // The shown rows: the sort applied, then the filter (every column, case-insensitive).
  reorder() {
    if (!this.rows) return;
    this.sel = null;
    let order = this.rows.map((_, i) => i);
    if (this.sort) {
      const { col: c, dir } = this.sort, sign = dir === "asc" ? 1 : -1, num = this.numeric[c];
      const key = this.rows.map(r => num ? (isNum(r[c] ?? "") ? toNum(r[c]) : -Infinity) : (r[c] ?? "").toLowerCase());
      order.sort((a, b) => (key[a] < key[b] ? -1 : key[a] > key[b] ? 1 : a - b) * sign);
    }
    if (this.query) {
      this.hay ??= this.rows.map(r => r.join("\u0001").toLowerCase());
      order = order.filter(i => this.hay[i].includes(this.query));
    }
    this.order = order;
  }

  sortBy(c, cx) {
    const dir = this.sort?.col === c ? (this.sort.dir === "asc" ? "desc" : null) : "asc";
    this.sort = dir ? { col: c, dir } : null;
    this.reorder();
    cx.notify();
  }

  // Each gesture keeps to the axis it started on, so a vertical swipe never drifts sideways.
  // Vertical scrolling stays with the row list; sideways is ours (Shift+wheel on a mouse).
  wheel(e, maxX, cx) {
    const now = Date.now(), dx = e.delta.x, dy = e.delta.y;
    if (e.touch_phase === "started" || now - (this.wheelAt ?? 0) > 180) this.axis = null;
    this.wheelAt = now;
    if (!this.axis && (dx || dy)) this.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    const h = e.modifiers?.shift && !dx ? dy : this.axis === "x" ? dx : 0;
    if (!h || !maxX) return;
    const next = Math.max(0, Math.min(maxX, (this.sx ?? 0) - h));
    if (next !== this.sx) { this.sx = next; cx.notify(); }
  }

  key(e, cx) {
    const k = e.keystroke;
    if (this.edit) {
      if (k === "escape") this.commitEdit(cx, false);
      return;
    }
    if (k === "cmd-z" || k === "cmd-shift-z" || k === "cmd-y") {
      if (!this.readonly) this.undo(cx, k !== "cmd-z");
      return;
    }
    if (k === "cmd-f") { this.filter.focus(); cx.notify(); return; }
    if (k === "escape" && this.query) { this.filter.set_value(""); this.query = ""; this.reorder(); cx.notify(); return; }
    const s = this.selected();
    if (!s) return;
    if (k === "cmd-c") return this.copy(s.value, "Cell");
    if (k === "cmd-shift-c") return this.copy(this.rows[s.r].join("\t"), "Row");
    if (k === "enter" || k === "f2") return this.startEdit(this.sel.i, this.sel.c, cx);
    if (k === "escape") { this.sel = null; cx.notify(); return; }
    const move = { up: [-1, 0], down: [1, 0], left: [0, -1], right: [0, 1], tab: [0, 1], "shift-tab": [0, -1] }[k];
    if (move) this.select(this.sel.i + move[0], this.sel.c + move[1], cx);
  }

  body(t) {
    if (this.error) return message(t, "Can't read this table", this.error);
    if (!this.rows) return message(t, "Loading…");
    if (!this.header.length) return message(t, "This file is empty");
    const colors = rainbow(t), color = c => colors[c % colors.length];
    const total = NUM + this.widths.reduce((a, b) => a + b, 0);
    const TOOL = 36, HEAD = 32;
    const width = Math.max(total, this.v.size.width), listH = Math.max(0, this.v.size.height - TOOL - HEAD);
    const zebra = `${t.foreground}05`;
    const cell = (c, el) => el.w(this.widths[c]).flex_none().px(10).truncate().when(this.numeric[c], e => e.text_right());
    const head = h_flex().h(HEAD).w(width).flex_none().items_end().bg(t.background).border_b(1).border_color(t.border).text_size(12).font_semibold()
      .child(div().w(NUM).flex_none().h_full().flex().items_center().justify_end().px(10).text_color(t.dim).font_normal().child("#"))
      .children(this.header.map((h, c) => {
        const sorted = this.sort?.col === c, num = this.numeric[c];
        const caret = svg(`mods/viewer/caret-${sorted && this.sort.dir === "desc" ? "down" : "up"}.svg`).size(12).flex_none()
          .text_color(sorted ? t.foreground : t.dim).opacity(sorted ? 1 : 0);
        const name = div().flex_1().min_w(0).truncate().text_color(color(c)).when(num, e => e.text_right()).child(h);
        // A 7px strip on the right edge resizes the column; double-click it to fit the contents.
        const grip = div().id(`resize-${c}`).absolute().top(0).bottom(0).right(-3).w(7).cursor_col_resize()
          .hover(s => s.bg(`${t.accent}55`))
          .on_mouse_down("left", (e, cx) => {
            cx.stop_propagation();
            if (e.click_count === 2) { this.widths[c] = this.fitWidth(c); cx.notify(); return; }
            this.resizing = { c, x: e.position.x, w: this.widths[c] };
          })
          .on_click((_e, cx) => cx.stop_propagation());
        return v_flex().id(`col-${c}`).relative().w(this.widths[c]).h_full().flex_none().cursor_pointer().hover(s => s.bg(t.hover))
          .tooltip(`${h} · column ${c + 1}${num ? " · numbers" : ""} · click to sort`)
          .accessibility_label(`${h}, ${sorted ? (this.sort.dir === "asc" ? "sorted ascending" : "sorted descending") : "not sorted"}`)
          .on_click((_e, cx) => this.sortBy(c, cx))
          .child(h_flex().flex_1().px(10).gap(6).items_center()
            .children(num ? [caret, name] : [name, caret]))
          .child(div().h(2).w_full().bg(color(c)).opacity(sorted ? 1 : 0.6))
          .child(grip);
      }));
    // Rows can't hold handlers: the list reports which row (by data index) and the press around
    // it says where, so which column.
    const rows = uniform_list("csv-rows", this.order.length, i => String(this.order[i]), range => {
      const out = [];
      for (let i = range.start; i < range.end; i++) {
        const r = this.rows[this.order[i]], rowSel = this.sel?.i === i;
        out.push(h_flex().h(ROW).w(width).items_center().text_size(12.5).when(i % 2 === 1, el => el.bg(zebra))
          .when(rowSel, el => el.bg(`${t.foreground}0a`))
          .child(div().w(NUM).flex_none().px(10).text_right().text_color(rowSel ? t.muted : t.dim).text_size(11.5).child(String(this.order[i] + 1)))
          .children(this.header.map((_, c) => {
            const on = rowSel && this.sel.c === c, editing = this.edit && this.edit.r === this.order[i] && this.edit.c === c;
            if (editing) return div().w(this.widths[c]).h(ROW).flex_none().px(4).flex().items_center().bg(t.background)
              .border_1().border_color(t.accent).child(Input.new(this.edit.state).w_full().h(ROW - 4).text_size(12.5).text_color(t.foreground));
            return cell(c, div().id(`cell-${i}-${c}`).h(ROW).flex().items_center().text_color(color(c)))
              .when(on, el => el.bg(t.selected).border_1().border_color(`${t.accent}99`))
              .child((r[c] ?? "").split("\n")[0]);
          })));
      }
      return out;
    }).h(listH).w(width).on_item_click((key, cx) => {
      const i = this.order.indexOf(Number(key)), p = this.press;
      if (i < 0 || !p) return;
      let x = p.x + (this.sx ?? 0) - NUM, c = 0;
      if (x < 0) return;
      while (c < this.widths.length - 1 && x >= this.widths[c]) x -= this.widths[c++];
      if (p.count === 2) this.startEdit(i, c, cx); else this.select(i, c, cx);
    });
    const toolbar = h_flex().h(TOOL).flex_none().px(10).gap(10).items_center().border_b(1).border_color(t.border)
      .child(searchBox(t, "csv-filter", "Filter rows (⌘F)", this.filter, Input.new(this.filter), Boolean(this.query), 300))
      .when(Boolean(this.query), el => el.child(div().text_size(11.5).text_color(t.dim)
        .child(`${this.order.length.toLocaleString()} of ${this.rows.length.toLocaleString()} rows`)))
      .child(div().flex_1())
      .when(Boolean(this.sort), el => el.child(chip(t, "csv-unsort", "Clear sort", cx => { this.sort = null; this.reorder(); cx.notify(); })));
    const view = this.v.size.width, maxX = Math.max(0, width - view);
    this.sx = Math.min(this.sx ?? 0, maxX);
    return v_flex().size_full()
      .on_window_mouse_move((e, cx) => {
        const r = this.resizing;
        if (!r) return;
        if (e.pressed_button !== "left") { this.resizing = null; return; }
        const z = settings().zoom || 1;
        this.widths[r.c] = Math.max(48, Math.min(1200, r.w + (e.position.x - r.x) / z));
        cx.notify();
      })
      .on_window_mouse_up("left", () => { this.resizing = null; })
      .child(toolbar)
      .child(div().relative().flex_1().min_h(0)
        .child(div().id("csv-x").size_full().overflow_hidden()
          .on_scroll_wheel((e, cx) => this.wheel(e, maxX, cx))
          .on_mouse_down("left", e => { this.press = { x: (e.local_position?.x ?? 0) / (settings().zoom || 1), count: e.click_count }; })
          .child(v_flex().relative().left(-this.sx).w(width).h_full().child(head).child(rows)))
        .when(maxX > 0, el => el.child(div().absolute().bottom(2).h(4).rounded(2).bg(t.muted).opacity(0.5)
          .w(Math.max(24, view * view / width)).left((this.sx / maxX) * (view - Math.max(24, view * view / width)))))
        .child(Scrollbar.vertical("csv-rows").absolute().top(HEAD).left(0).right(0).bottom(0))
        .when(this.query && !this.order.length, el => el.child(div().absolute().top(HEAD + 24).left(0).right(0).text_center().text_size(12.5).text_color(t.dim).child("No rows match"))));
  }

  status(t) {
    const left = [];
    const s = this.selected();
    if (s) {
      // A selected cell: its column's numbers over the rows shown.
      const st = this.stats(s.c), name = this.header[s.c];
      left.push(div().max_w(160).truncate().text_color(t.muted).child(name));
      if (st.sum !== undefined) left.push(
        div().child(`Sum ${fmtNum(st.sum)}`), div().child(`Avg ${fmtNum(st.avg)}`), div().child(`Min ${fmtNum(st.min)}`), div().child(`Max ${fmtNum(st.max)}`));
      left.push(div().child(`${st.distinct.toLocaleString()} distinct`));
      if (st.empty) left.push(div().child(`${st.empty.toLocaleString()} empty`));
    } else if (this.rows) {
      left.push(div().child(`${this.rows.length.toLocaleString()}${this.truncated ? "+" : ""} rows`));
      left.push(div().child(`${this.header.length} columns`));
      left.push(div().child(this.format ?? DELIMS[this.delim] ?? "delimited"));
      if (this.bytes) left.push(div().child(fmtBytes(this.bytes)));
    }
    if (this.truncated) left.push(div().text_color(t.muted).child(`First ${MAX_ROWS.toLocaleString()} rows, read-only`));
    if (this.dirty) left.push(unsaved(t));
    const right = this.extraStatus?.(t) ?? [];
    if (!this.dirty && !this.readonly) right.push(chip(t, "raw", "Edit as text", cx => this.v.switchKind("text", cx)), sep(t));
    return { left, right };
  }
}

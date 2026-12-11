import { div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState } from "gpui-base";
import { exec, readTextFile, writeTextFile, theme, settings, window, notify } from "herdr";
import { extOf, baseName, fmtBytes, markDirty, pin, chip, toggle, message, sep, unsaved, TREEABLE } from "./util.js";
import { languageFor } from "./lang.js";
import { viewSwitch } from "./data.js";

const LIMIT = 1024 * 1024;

function indentOf(text) {
  const lines = text.split("\n", 400);
  if (lines.filter(l => l.startsWith("\t")).length > lines.filter(l => l.startsWith("  ")).length) return { size: 4, hard: true };
  const widths = lines.map(l => /^( +)\S/.exec(l)?.[1].length).filter(Boolean);
  return { size: widths.length && widths.filter(w => w % 4 === 0).length === widths.length && !widths.includes(2) ? 4 : 2, hard: false };
}

export class TextKind {
  constructor(v) {
    this.v = v;
    this.ext = extOf(v.path);
    this.wrap = null;
    this.dirty = false;
  }

  async stamp() {
    const r = await exec("stat", ["-f", "%m %z", this.v.path], { on: this.v.on }).catch(() => null);
    return r?.code === 0 ? r.stdout.trim() : null;
  }

  async load(cx) {
    const { path, on } = this.v;
    try {
      const st = await this.stamp();
      this.bytes = st ? Number(st.split(" ")[1]) : null;
      let text;
      if (this.bytes > LIMIT) {
        const r = await exec("head", ["-c", String(4 * LIMIT), path], { on });
        text = r.stdout;
        this.readonly = `Large file (${fmtBytes(this.bytes)}): read-only${this.bytes > 4 * LIMIT ? ", first 4 MB shown" : ""}`;
      } else {
        text = await readTextFile(path, { on });
      }
      if (text === null) { this.error = "This file is no longer available"; return; }
      if (text.includes("\0")) {
        this.binary = true;
        this.v.switchKind("hex", cx);
        return;
      }
      if (on) this.readonly ??= "Remote file: read-only";
      this.saved = text;
      this.mtime = st;
      // Unsaved edits outlive a reload of the mod or the app, as long as the file hasn't changed since.
      const draft = this.readonly ? null : this.draft();
      if (draft && draft.base === st && draft.text !== text) {
        this.makeState(draft.text);
        this.dirty = true;
        markDirty(path, true);
        pin(path);
      } else {
        if (draft) localStorage.removeItem("draft");
        this.makeState(text);
      }
    } catch (e) {
      if (/UTF-8/i.test(String(e?.message ?? e))) { this.binary = true; this.v.switchKind("hex", cx); return; }
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
  }

  makeState(text) {
    const t = theme(), s = settings(), indent = indentOf(text);
    [this.lang, this.langName] = languageFor(this.v.path, text);
    this.wrap ??= this.lang === "txt";
    this.state?.release();
    this.state = EditorState.new({
      language: this.lang, value: text, readonly: Boolean(this.readonly),
      font_family: s.font_family, font_size: s.font_size, soft_wrap: this.wrap,
      tab_size: indent.size, hard_tabs: indent.hard,
      syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6, boolean: t.ansi1, heading: t.ansi4, link: t.ansi6 },
    });
    this.lines = text.split("\n").length;
    this.history = { undos: [], redos: [], base: { text, range: { start: 0, end: 0 } }, burst: false, at: 0 };
    this.state.on("change", (_e, cx) => { this.record(cx); this.changed(cx); });
  }

  // Our own undo history, used when ⌘Z reaches the view (the editor didn't handle it itself).
  // A burst of typing is one step; a pause of 700 ms ends it.
  record(cx) {
    const h = this.history;
    if (!h || h.restoring) return;
    // The change event from our own set_value can arrive after undo() returns.
    if (h.restored !== undefined && this.state.value() === h.restored) { h.restored = undefined; return; }
    h.restored = undefined;
    if (!h.burst) {
      h.undos.push(h.base);
      if (h.undos.length > 300) h.undos.shift();
      h.redos = [];
      h.burst = true;
    }
    h.at = Date.now();
    cx.timer.after(750, () => {
      if (h.burst && Date.now() - h.at >= 700) this.settle();
    });
  }

  settle() {
    const h = this.history;
    h.burst = false;
    h.base = { text: this.state.value(), range: this.state.selected_range() };
  }

  undo(cx, redo = false) {
    const h = this.history;
    if (!h || this.readonly) return;
    if (h.burst) this.settle();
    const from = redo ? h.redos : h.undos, to = redo ? h.undos : h.redos;
    const snap = from.pop();
    if (!snap) return;
    to.push({ text: this.state.value(), range: this.state.selected_range() });
    h.restoring = true;
    h.restored = snap.text;
    this.state.set_value(snap.text);
    this.state.set_selected_range(snap.range);
    h.restoring = false;
    h.base = snap;
    this.changed(cx);
  }

  key(e, cx) {
    const k = e.keystroke;
    if (k === "cmd-z" || k === "cmd-shift-z" || k === "cmd-y") {
      cx.stop_propagation();
      this.undo(cx, k !== "cmd-z");
    }
  }

  // What the buffer holds now, and how to replace it with text from disk.
  currentText() {
    return this.state.value();
  }

  replaceText(text) {
    this.state.set_value(text);
    this.lines = text.split("\n").length;
  }

  changed(cx) {
    const value = this.currentText();
    const dirty = value !== this.saved;
    this.lines = value.split("\n").length;
    if (dirty !== this.dirty) {
      this.dirty = dirty;
      markDirty(this.v.path, dirty);
      if (dirty) pin(this.v.path);
    }
    this.keepDraft(cx);
    cx.notify();
  }

  // localStorage is already scoped to this mod and its props, so to this file.
  draft() {
    try { return JSON.parse(localStorage.getItem("draft") ?? "null"); } catch { return null; }
  }

  keepDraft(cx) {
    if (this.draftDue) return;
    this.draftDue = true;
    cx.timer.after(400, () => {
      this.draftDue = false;
      if (this.closed) return;
      if (this.dirty) localStorage.setItem("draft", JSON.stringify({ base: this.mtime, text: this.currentText() }));
      else localStorage.removeItem("draft");
    });
  }

  // From the view's clock. Every 2.5 s it polls the file's mtime: a clean buffer follows the disk,
  // a dirty one offers a choice.
  tick(cx, n, shown) {
    if (!shown || n % 10 || this.v.on || !this.state || window()?.active === false || this.saving || this.checking) return false;
    this.checking = true;
    cx.spawn(async cx => {
      try {
        const st = await this.stamp();
        if (!st || st === this.mtime) return;
        this.mtime = st;
        const text = await readTextFile(this.v.path).catch(() => null);
        if (text === null || text === this.saved) return;
        if (this.dirty) { this.conflict = text; cx.notify(); return; }
        this.saved = text;
        this.replaceText(text);
        cx.notify();
      } finally {
        this.checking = false;
      }
    });
    return false;
  }

  reload(cx) {
    const text = this.conflict;
    this.conflict = null;
    this.saved = text;
    this.replaceText(text);
    this.dirty = false;
    markDirty(this.v.path, false);
    localStorage.removeItem("draft");
    cx.notify();
  }

  save(cx) {
    cx.spawn(async cx => this.saveNow(cx));
  }

  async saveNow(cx) {
    if (!this.state || this.readonly || this.saving || (!this.dirty && !this.conflict)) return;
    this.saving = true;
    const text = this.currentText();
    try {
      const expected = this.conflict ?? this.saved;
      await writeTextFile(this.v.path, text, expected);
      this.saved = text;
      this.conflict = null;
      this.dirty = false;
      markDirty(this.v.path, false);
      localStorage.removeItem("draft");
      this.mtime = await this.stamp();
    } catch (e) {
      const disk = await readTextFile(this.v.path).catch(() => null);
      if (disk !== null && disk !== this.saved) this.conflict = disk;
      else notify({ title: `Couldn't save ${baseName(this.v.path)}`, body: String(e?.message ?? e), level: "error" });
    } finally {
      this.saving = false;
      cx.notify();
    }
  }

  command(c, cx) {
    if (c === "save") this.save(cx);
  }

  focusTarget() {
    return this.state;
  }

  // Not called when the mod reloads in place, so drafts only end with the tab.
  close() {
    this.closed = true;
    localStorage.removeItem("draft");
    markDirty(this.v.path, false);
    this.state?.release();
  }

  body(t) {
    if (this.error) return message(t, "Can't open this file", this.error);
    if (!this.state) return message(t, "Loading…");
    const s = settings();
    const content = Editor.new(this.state).font_family(s.font_family).text_size(s.font_size).size_full();
    return v_flex().size_full()
      .when(Boolean(this.conflict), el => el.child(this.conflictBanner(t)))
      .child(div().flex_1().min_h(0).child(content));
  }

  conflictBanner(t) {
    return h_flex().h(32).flex_none().px(12).gap(10).items_center().bg(t.raised).border_b(1).border_color(t.border).text_size(12)
      .child(div().size(6).rounded(3).bg(t.blocked))
      .child(div().flex_1().text_color(t.foreground).child("This file changed on disk while you were editing."))
      .child(chip(t, "conflict-reload", "Load disk version", cx => this.reload(cx)))
      .child(chip(t, "conflict-keep", "Overwrite with mine", cx => this.save(cx)));
  }

  wrapToggle(t) {
    return toggle(t, "wrap", "mods/viewer/wrap.svg", "Word wrap", this.wrap, cx => {
      this.wrap = !this.wrap;
      this.state.set_soft_wrap(this.wrap);
      cx.notify();
    });
  }

  status(t) {
    const left = [div().child(this.langName ?? languageFor(this.v.path)[1])];
    if (this.state) left.push(div().child(`${this.lines.toLocaleString()} lines`));
    if (this.bytes != null) left.push(div().child(fmtBytes(this.bytes)));
    if (this.readonly) left.push(div().text_color(t.muted).child(this.readonly));
    else if (this.state) left.push(this.dirty
      ? unsaved(t)
      : div().child("Saved"));
    const right = [];
    if (this.state) right.push(this.wrapToggle(t), sep(t));
    if (this.state && TREEABLE.includes(this.ext) && !this.dirty) right.push(viewSwitch(t, "text", this.v), sep(t));
    return { left, right };
  }
}

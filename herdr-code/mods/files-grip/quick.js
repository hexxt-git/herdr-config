// Quick Open (⌘P): find a file in the project by typing parts of its name. Recent files come first;
// "name:42" opens at that line and ":42" goes to that line in the shown file. The overlay covers the
// window so it can sit at the top like VS Code's; a click beside the card closes it.
import { div, svg, image } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, ScrollHandle } from "gpui-base";
import { props, closeOverlay, openOverlay, theme, exec, shared, setShared, checking } from "herdr";
import { fuzzy, splitLine } from "./git.js";
import { location, under, baseName, icon, openFile, shownViewerTab, repaintNewIcons } from "./repo.js";
import { look, spinner, I } from "./ui.js";
import { Entrance, popIn } from "./motion.js";

const SHOWN = 60, MAX_FILES = 60000;

export function openQuick() {
  openOverlay({ mod: "files-grip", kind: "popup", frame: "none", width: 1, height: 1, at: { x: 0, y: 0 }, props: { kind: "quick" } });
}

// Recently opened files, newest first (absolute paths).
export function noteRecent(path) {
  const list = shared("files.recent") ?? [];
  if (list[0] === path) return;
  setShared("files.recent", [path, ...list.filter(p => p !== path)].slice(0, 40));
}

export class QuickOpen {
  constructor(cx) {
    this.input = InputState.new({ placeholder: "Search files by name (append :line to go to a line)" });
    this.input.on("change", (_e, cx) => { this.at = 0; cx.notify(); });
    this.input.on("submit", (_e, cx) => this.choose(this.items()[this.at], cx));
    this.input.focus();
    cx.timer.after(60, () => this.input.focus());
    this.scroll = ScrollHandle.new();
    this.entrance = new Entrance(cx);
    this.at = 0;
    this.files = null;
    const here = location();
    this.on = here.on ?? null;
    if (here.cwd && !checking()) cx.spawn(async cx => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: here.cwd, on: this.on });
        this.root = top.code === 0 ? top.stdout.trim() : here.cwd;
        const r = top.code === 0
          ? await exec("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--deduplicate"], { cwd: this.root, on: this.on })
          : await exec("rg", ["--files", "--hidden", "-g", "!.git", "-0"], { cwd: this.root, on: this.on });
        this.files = r.stdout.split("\0").filter(Boolean).slice(0, MAX_FILES);
        // Deleted but still tracked files aren't worth offering.
        if (top.code === 0) {
          const gone = await exec("git", ["ls-files", "-z", "--deleted"], { cwd: this.root, on: this.on });
          const g = new Set(gone.stdout.split("\0").filter(Boolean));
          if (g.size) this.files = this.files.filter(f => !g.has(f));
        }
      } catch (e) { this.files = []; this.error = String(e?.message ?? e); }
      cx.notify();
    });
    else this.files = [];
  }

  items() {
    const { text, line, col } = splitLine(this.input.value());
    const q = text.trim();
    const current = shownViewerTab();
    if (!q && line) return current && !current.view ? [{ gotoLine: line, col, path: current.path }] : [];
    if (!this.files) return [];
    if (!q) {
      const recent = (shared("files.recent") ?? []).filter(p => this.root && p.startsWith(this.root + "/") && p !== current?.path)
        .map(p => ({ rel: p.slice(this.root.length + 1), positions: [], recent: true }));
      const seen = new Set(recent.map(r => r.rel));
      const rest = this.files.filter(f => !seen.has(f)).slice(0, Math.max(0, SHOWN - recent.length)).map(rel => ({ rel, positions: [] }));
      return [...recent.slice(0, SHOWN), ...rest];
    }
    const scored = [];
    for (const rel of this.files) {
      const m = fuzzy(q, rel);
      if (m) scored.push({ rel, ...m, line, col });
    }
    scored.sort((a, b) => b.score - a.score || a.rel.length - b.rel.length);
    return scored.slice(0, SHOWN);
  }

  choose(item, cx) {
    if (!item || this.opening) return;
    if (item.gotoLine) {
      setShared("viewer.goto", { path: item.path, line: item.gotoLine, col: item.col ?? 1, len: 0, n: Date.now() });
      closeOverlay(props().overlay);
      return;
    }
    const path = under(this.root, item.rel);
    this.opening = true;
    cx.notify();
    // Stay open until the tab exists: closing ends this popup's tasks.
    cx.spawn(async () => {
      noteRecent(path);
      await openFile({ path, on: this.on, root: this.root, keep: true, goto: item.line ? { line: item.line, col: item.col ?? 1, len: 0 } : null });
      closeOverlay(props().overlay);
    });
  }

  // The path with the matched characters picked out.
  label(t, l, rel, positions) {
    const nameAt = rel.lastIndexOf("/") + 1;
    const marked = new Set(positions);
    const runs = (from, to, color) => {
      const out = [];
      let i = from;
      while (i < to) {
        const hit = marked.has(i);
        let j = i;
        while (j < to && marked.has(j) === hit) j++;
        out.push(div().flex_none().when(hit, el => el.text_color(l.text).font_semibold()).when(!hit, el => el.text_color(color)).child(rel.slice(i, j)));
        i = j;
      }
      return out;
    };
    return h_flex().flex_1().min_w(0).gap(8).items_baseline()
      .child(h_flex().flex_none().children(runs(nameAt, rel.length, l.text)))
      .when(nameAt > 0, el => el.child(h_flex().min_w(0).overflow_hidden().text_size(11.5).children(runs(0, nameAt - 1, l.hint))));
  }

  render(cx) {
    const t = theme(), l = look(t);
    const items = this.items();
    this.at = Math.min(this.at, Math.max(0, items.length - 1));
    const rows = items.map((it, i) => {
      const sel = i === this.at;
      if (it.gotoLine) return h_flex().id("qo-goto").h(32).flex_none().px(10).gap(10).rounded(9).items_center().cursor_pointer().bg(l.selected)
        .on_click((_e, cx) => this.choose(it, cx))
        .child(svg(I("corner-down-left")).size(14).text_color(l.icon))
        .child(div().text_color(l.text).child(`Go to line ${it.gotoLine}${it.col ? `, column ${it.col}` : ""} in ${baseName(it.path)}`));
      return h_flex().id(`qo-${it.rel}`).h(32).flex_none().px(10).gap(10).rounded(9).items_center().cursor_pointer()
        .when(sel, el => el.bg(l.selected)).hover(s => s.bg(l.hover))
        .on_click((_e, cx) => { this.at = i; this.choose(it, cx); })
        .child(image(icon(it.rel, false, false)).size(16).flex_none())
        .child(this.label(t, l, it.rel, it.positions))
        .when(Boolean(it.line), el => el.child(div().flex_none().text_size(11).text_color(l.hint).child(`:${it.line}`)))
        .when(sel && this.opening, el => el.child(spinner(t, 12)));
    });
    const empty = this.files === null ? "Listing files…" : this.error ? this.error
      : !items.length ? (this.input.value().trim() ? "No matching files" : "Type to search files") : null;
    const card = popIn(v_flex(), this.entrance).id("quick-card").w(620).max_h(460).flex_none().p(6).gap(4).rounded(14).bg(l.panel).border_1().border_color(l.line).shadow_lg()
      .text_size(13)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .child(h_flex().h(36).flex_none().px(10).gap(9).items_center().rounded(9).bg(l.hover)
        .child(svg(I("search")).size(14).flex_none().text_color(l.icon))
        .child(Input.new(this.input).flex_1().h_full().text_size(13.5).text_color(l.text))
        .when(this.files === null, el => el.child(spinner(t, 12))))
      .when(items[0]?.recent, el => el.child(div().px(10).pt(4).text_size(11).text_color(l.hint).child("Recently opened")))
      .child(v_flex().id("quick-list").flex_shrink(1).min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).children(rows)
        .when(Boolean(empty), el => el.child(div().px(10).py(8).text_color(l.hint).child(empty))));
    repaintNewIcons(cx);
    return div().id("quick").size_full().flex().flex_col().items_center().pt(64)
      .on_mouse_down("left", () => closeOverlay(props().overlay))
      .on_key_down((e, cx) => {
        if (e.key === "escape") closeOverlay(props().overlay);
        else if (e.key === "down") this.at = Math.min(items.length - 1, this.at + 1);
        else if (e.key === "up") this.at = Math.max(0, this.at - 1);
        else return;
        this.scroll.scroll_to_item(this.at);
        cx.stop_propagation();
        cx.notify();
      })
      .child(card);
  }
}

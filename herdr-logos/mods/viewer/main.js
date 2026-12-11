// Opens one file in a tab: code and text in an editor; images, video, audio, PDF and CSV in viewers.
// The Files panel (files-grip) opens these with props { path, on, root }.
import { View, div } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, props, theme, settings, nextCommand, panes, run, checking, shared, setShared, window } from "herdr";
import { kindOf, baseName, pruneCache, iconButton, message } from "./util.js";
import { TextKind } from "./text.js";
import { ImageKind } from "./image.js";
import { PdfKind } from "./pdf.js";
import { CsvKind } from "./csv.js";
import { AudioKind, VideoKind } from "./media.js";
import { MarkdownKind } from "./markdown.js";
import { TreeKind } from "./data.js";
import { SqliteKind } from "./sqlite.js";
import { ArchiveKind } from "./archive.js";
import { FontKind } from "./font.js";
import { HexKind } from "./hex.js";
import { DiffKind } from "./diff.js";
import { OfficeKind } from "./office.js";

const KINDS = {
  text: TextKind, markdown: MarkdownKind, image: ImageKind, pdf: PdfKind, csv: CsvKind, audio: AudioKind, video: VideoKind,
  tree: TreeKind, sqlite: SqliteKind, archive: ArchiveKind, font: FontKind, hex: HexKind, diff: DiffKind, office: OfficeKind,
};
// New each time this source loads. A reload keeps the view but stops its tasks and timers,
// so a copy that sees a different build restarts what it was doing.
const BUILD = Symbol("build");

export default class Viewer extends View {
  init(_props, cx) {
    const p = props();
    this.path = p?.path ?? null;
    this.on = p?.on ?? null;
    this.root = p?.root ?? null;
    this.size = { width: 0, height: 0 };
    this.focus = cx.focus_handle();
    this.build = BUILD;
    pruneCache();
    if (this.path) this.switchKind(kindOf(this.path), cx);
    this.listen(cx);
    this.startTicker(cx);
  }

  // One clock for the whole view, four times a second, restarted by revive() after a reload.
  // Periodic work lives here as impl.tick(cx, n, shown), which says whether to redraw. `shown` is
  // false while the window is covered or hidden: polling waits then, but a track still has to end
  // on time.
  startTicker(cx) {
    const me = Symbol("ticker");
    this.ticker = me;
    let n = 0;
    cx.timer.every(250, cx => {
      if (this.ticker !== me) return;
      n++;
      const shown = window()?.visible !== false;
      // Picture bursts are short, so they run hidden too; a view left stale while hidden stays stale.
      let redraw = this.redraws > 0;
      if (redraw) this.redraws--;
      try {
        if (this.impl?.tick?.(cx, n, shown)) {
          if (shown) redraw = true; else this.owed = true;
        }
      } catch (e) {
        console.log(`viewer tick: ${e?.message ?? e}`);
      }
      if (shown && this.owed) { this.owed = false; redraw = true; }
      if (redraw) cx.notify();
    });
  }

  // A picture written to the cache paints a frame or two after it's first shown, with nothing to
  // say when; redrawing for the next two seconds catches it.
  pictureAdded() {
    this.redraws = 8;
  }

  listen(cx) {
    cx.spawn(async cx => {
      for (;;) {
        const c = await nextCommand();
        if (c === "focus") (this.impl?.focusTarget?.() ?? this.focus).focus();
        // ⌘B is bound here for Markdown bold; anywhere else it keeps folding the sidebar.
        else if (c === "bold" && this.kind !== "markdown") {
          if (shared("layout") === "herdr-logos") run("logo-tabs.sidebar");
          else run("layout.toggle", { id: "sidebar" });
        }
        else this.impl?.command?.(c, cx);
        cx.notify();
      }
    });
  }

  revive(cx) {
    this.build = BUILD;
    this.listen(cx);
    this.startTicker(cx);
    if (this.impl && !this.impl.loaded) this.startLoad(cx);
  }

  switchKind(kind, cx) {
    this.impl?.close?.();
    this.kind = kind;
    this.impl = new KINDS[kind](this);
    if (cx) this.startLoad(cx);
    else this.pendingLoad = true;
  }

  // Loads run as their own task: its cx stays valid across the awaits inside.
  startLoad(cx) {
    const impl = this.impl;
    cx.spawn(async cx => { await impl.load(cx); impl.loaded = true; cx.notify(); });
  }

  // A pane mod isn't told its pane id. The Files panel names the panes it opens; for any other
  // way in, the one unnamed viewer pane is this new copy, so it takes the file's name.
  nameOwnPane() {
    if (this.named || !this.path || checking()) return;
    const unnamed = panes().filter(p => p.mod === "viewer" && !p.name);
    if (unnamed.length > 1) return;
    this.named = true;
    if (unnamed.length !== 1) return;
    this.own = { pane: unnamed[0].pane, tab: unnamed[0].tab };
    run("pane.rename", { pane: this.own.pane, name: baseName(this.path) });
  }

  // Shows another file in this same tab (the next image in its folder, say), keeping the tab's
  // name, the pane's path and the Files panel's record of the tab in step.
  showFile(path, cx) {
    const old = this.path, tabs = shared("viewer.tabs") ?? {};
    const tabId = Object.keys(tabs).find(id => tabs[id].path === old);
    this.path = path;
    if (tabId) {
      setShared("viewer.tabs", { ...tabs, [tabId]: { ...tabs[tabId], path } });
      run("tab.rename", { id: tabId, name: baseName(path) });
      const pane = panes().find(p => p.mod === "viewer" && p.tab === tabId);
      const root = tabs[tabId].root;
      const rel = root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : baseName(path);
      if (pane) run("pane.rename", { pane: pane.pane, name: rel.split("/").join("  ›  ") });
    } else if (this.own) {
      run("tab.rename", { id: this.own.tab, name: baseName(path) });
      run("pane.rename", { pane: this.own.pane, name: baseName(path) });
    }
    this.switchKind(kindOf(path), cx);
  }

  async close() {
    this.ticker = null;
    await this.impl?.close?.();
  }

  render(cx) {
    const t = theme();
    if (this.build !== BUILD) this.revive(cx);
    if (this.pendingLoad) { this.pendingLoad = false; this.startLoad(cx); }
    this.nameOwnPane();
    if (!this.path) return v_flex().size_full().bg(t.background).child(message(t, "No file", "Open a file from the Files panel."));
    const { left, right } = this.impl.status(t, cx);
    const local = !this.on;
    return v_flex().id("viewer").track_focus(this.focus).size_full().min_h(0).overflow_hidden()
      .bg(t.background).text_color(t.foreground).text_size(13)
      .on_key_down((e, cx) => this.impl.key?.(e, cx))
      .on_mouse_down("left", () => { if (!this.impl.focusTarget?.()) this.focus.focus(); })
      .child(div().id("viewer-body").relative().flex_1().min_h(0).overflow_hidden()
        .on_size_change((s, cx) => {
          const z = settings().zoom || 1;
          this.size = { width: s.width / z, height: s.height / z };
          cx.notify();
        })
        .child(this.impl.body(t, cx)))
      .child(h_flex().h(26).flex_none().pl(12).pr(6).gap(12).items_center().border_t(1).border_color(t.border)
        .text_size(11.5).text_color(t.dim).whitespace_nowrap()
        .children(left)
        .child(div().flex_1())
        .children(right)
        .when(local, el => el
          .child(iconButton(t, "reveal", "mods/viewer/reveal.svg", "Reveal in Finder", () => exec("open", ["-R", this.path]).catch(() => {}), 20))
          .child(iconButton(t, "external", "mods/viewer/external.svg", "Open in default app", () => exec("open", [this.path]).catch(() => {}), 20))));
  }
}

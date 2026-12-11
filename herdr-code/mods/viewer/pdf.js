import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex, ScrollHandle, InputState, Input } from "gpui-base";
import { exec, window, notify } from "herdr";
import { readdir } from "fs/promises";
import { cacheFor, fmtBytes, chip, iconButton, message, sep } from "./util.js";
import { copyText } from "./sys.js";

const MAX_PAGES = 500, RENDER_WIDTH = 1700, GAP = 14, PAD = 20;

export class PdfKind {
  constructor(v) {
    this.v = v;
    this.zoom = 1;
    this.page = 1;
    this.rendered = new Set();
    this.scroll = ScrollHandle.new();
    this.thumbScroll = ScrollHandle.new();
  }

  async load(cx) {
    const { path } = this.v;
    try {
      if (this.v.on) throw new Error("PDFs on other machines can't be shown yet");
      this.cache = await cacheFor(path);
      const info = await exec("pdfinfo", [path]);
      if (info.code !== 0) throw new Error(info.stderr.trim() || "Not a readable PDF");
      this.total = Number(/^Pages:\s+(\d+)/m.exec(info.stdout)?.[1] ?? 0);
      this.title = /^Title:\s+(.+)$/m.exec(info.stdout)?.[1]?.trim();
      this.count = Math.min(this.total, MAX_PAGES);
      const sizes = await exec("pdfinfo", ["-f", "1", "-l", String(this.count), path]);
      this.sizes = [];
      for (const m of sizes.stdout.matchAll(/^Page\s+(\d+) size:\s+([\d.]+) x ([\d.]+)/gm)) this.sizes[Number(m[1])] = [Number(m[2]), Number(m[3])];
      for (const m of sizes.stdout.matchAll(/^Page\s+(\d+) rot:\s+(\d+)/gm))
        if (Number(m[2]) % 180 === 90 && this.sizes[Number(m[1])]) this.sizes[Number(m[1])].reverse();
      for (const f of await readdir(this.cache.abs)) {
        const n = /^p(\d+)\.png$/.exec(f)?.[1];
        if (n) this.rendered.add(Number(n));
      }
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
    if (this.error) return;
    this.pump(cx);
  }

  // From the view's clock: follows the scroll position to the page on screen.
  tick(cx, n, shown) {
    if (shown) this.track(cx);
    return false;
  }

  close() {
    this.find?.release();
  }

  size(i) {
    return this.sizes[i] ?? this.sizes[1] ?? [612, 792];
  }

  pageWidth() {
    return Math.max(120, Math.min(this.v.size.width - 2 * PAD - 16, 980) * this.zoom);
  }

  // Which page is at the top of the view, from the scroll offset and the page heights.
  track(cx) {
    if (window()?.visible === false || !this.count) return;
    const y = this.scroll.offset().y, w = this.pageWidth();
    let top = PAD, page = this.count;
    for (let i = 1; i <= this.count; i++) {
      const [pw, ph] = this.size(i), h = w * ph / pw;
      if (y < top + h + GAP / 2 - 40) { page = i; break; }
      top += h + GAP;
    }
    if (page !== this.page) { this.page = page; cx.notify(); this.pump(cx); }
  }

  next() {
    for (let d = 0; d < this.count; d++) {
      for (const i of [this.page + d, this.page - d]) if (i >= 1 && i <= this.count && !this.rendered.has(i)) return i;
    }
    return null;
  }

  pump(cx) {
    if (this.pumping) return;
    this.pumping = true;
    cx.spawn(async cx => {
      try {
        for (let i = this.next(); i !== null; i = this.next()) {
          const r = await exec("pdftoppm", ["-f", String(i), "-l", String(i), "-singlefile", "-png", "-scale-to-x", String(RENDER_WIDTH), "-scale-to-y", "-1", this.v.path, `${this.cache.abs}/p${i}`], { timeout: 60000 });
          if (r.code !== 0) { this.error = r.stderr.trim() || `Page ${i} couldn't be rendered`; break; }
          this.rendered.add(i);
          this.v.pictureAdded();
          cx.notify();
        }
      } catch (e) {
        this.error = String(e?.message ?? e);
      } finally {
        this.pumping = false;
        cx.notify();
      }
    });
  }

  setZoom(z, cx) {
    this.zoom = Math.min(4, Math.max(0.25, z));
    cx.notify();
  }

  goTo(page, cx) {
    this.page = page;
    this.scroll.scroll_to_item(page - 1);
    this.thumbScroll?.scroll_to_item(page - 1);
    this.pump(cx);
    cx.notify();
  }

  // Page texts from pdftotext, split at its form feeds; read once, on the first search.
  async texts() {
    if (this.pageText) return this.pageText;
    const r = await exec("pdftotext", ["-l", String(this.count), "-enc", "UTF-8", this.v.path, "-"], { timeout: 60000 }).catch(() => null);
    return (this.pageText = (r?.stdout ?? "").split("\f").map(s => s.toLowerCase()));
  }

  openFind(cx) {
    if (!this.find) {
      this.find = InputState.new({ placeholder: "Find in document" });
      this.find.on("change", (_e, cx) => this.search(cx));
      this.find.on("submit", (e, cx) => this.stepMatch(e?.shift ? -1 : 1, cx));
    }
    this.finding = true;
    this.find.focus();
    cx.notify();
  }

  closeFind(cx) {
    this.finding = false;
    this.matches = null;
    this.v.focus.focus();
    cx.notify();
  }

  search(cx) {
    const q = this.find.value().trim().toLowerCase();
    cx.spawn(async cx => {
      const texts = q ? await this.texts() : [];
      if (this.find.value().trim().toLowerCase() !== q) return;
      this.matches = q ? texts.map((s, i) => [i + 1, s.split(q).length - 1]).filter(([, n]) => n > 0) : null;
      this.match = 0;
      if (this.matches?.length) this.goTo(this.matches[0][0], cx);
      cx.notify();
    });
  }

  stepMatch(by, cx) {
    const m = this.matches;
    if (!m?.length) return;
    this.match = (this.match + by + m.length) % m.length;
    this.goTo(m[this.match][0], cx);
  }

  copyPage(cx) {
    const p = this.page;
    cx.spawn(async () => {
      const text = await exec("pdftotext", ["-f", String(p), "-l", String(p), "-layout", "-enc", "UTF-8", this.v.path, "-"]).catch(() => null);
      const r = text?.code === 0 ? await copyText(text.stdout).catch(() => null) : null;
      notify(r?.code === 0 ? { title: `Page ${p} text copied`, timeout: 1500 } : { title: "Couldn't copy this page's text", level: "error" });
    });
  }

  command(c, cx) {
    if (c === "find") this.openFind(cx);
    else if (c === "thumbnails") { this.thumbs = !this.thumbs; cx.notify(); }
    else if (c === "copy-page") this.copyPage(cx);
  }

  key(e, cx) {
    const k = e.keystroke;
    if (k === "cmd-f") return this.openFind(cx);
    if (k === "escape" && this.finding) return this.closeFind(cx);
    if (this.finding && k === "cmd-g") return this.stepMatch(1, cx);
    if (this.finding && k === "cmd-shift-g") return this.stepMatch(-1, cx);
    if (this.finding) return;
    if (e.key === "=" || e.key === "+") this.setZoom(this.zoom * 1.2, cx);
    else if (e.key === "-") this.setZoom(this.zoom / 1.2, cx);
    else if (e.key === "0") this.setZoom(1, cx);
  }

  findBar(t) {
    const m = this.matches, count = m == null ? "" : m.length ? `Page ${m[this.match][0]} · ${this.match + 1} of ${m.length} pages` : "No matches";
    return h_flex().h(34).flex_none().px(12).gap(8).items_center().border_b(1).border_color(t.border).bg(t.background)
      .child(svg("mods/viewer/icons/search.svg").size(13).text_color(t.dim))
      .child(Input.new(this.find).flex_1().h(24).text_size(12.5).text_color(t.foreground))
      .child(div().flex_none().text_size(11.5).text_color(m && !m.length ? t.blocked : t.dim).child(count))
      .child(iconButton(t, "find-prev", "mods/viewer/icons/arrow-up.svg", "Previous match (⇧Enter)", cx => this.stepMatch(-1, cx), 20))
      .child(iconButton(t, "find-next", "mods/viewer/icons/arrow-down.svg", "Next match (Enter)", cx => this.stepMatch(1, cx), 20))
      .child(iconButton(t, "find-close", "mods/viewer/icons/x.svg", "Close (Esc)", cx => this.closeFind(cx), 20));
  }

  thumbList(t) {
    const tw = 104, items = [];
    for (let i = 1; i <= this.count; i++) {
      const [pw, ph] = this.size(i), on = i === this.page, hit = this.matches?.some(([p]) => p === i);
      items.push(v_flex().id(`thumb-${i}`).flex_none().items_center().gap(4).py(6).cursor_pointer()
        .accessibility_label(`Page ${i}`)
        .on_click((_e, cx) => this.goTo(i, cx))
        .child(div().w(tw).h(tw * ph / pw).bg("#ffffff").rounded(2).overflow_hidden().border_2()
          .border_color(on ? t.accent : "#00000000")
          .when(this.rendered.has(i), el => el.child(image(`${this.cache.rel}/p${i}.png`).size_full())))
        .child(div().text_size(11).text_color(on ? t.foreground : hit ? t.accent : t.dim).child(String(i))));
    }
    return v_flex().id("pdf-thumbs").w(136).h_full().flex_none().overflow_y_scrollbar().track_scroll(this.thumbScroll)
      .border_r(1).border_color(t.border).py(8).children(items);
  }

  body(t) {
    if (this.error && !this.rendered.size) return message(t, "Can't show this PDF", this.error);
    if (!this.count) return message(t, this.total === 0 ? "This PDF has no pages" : "Loading…");
    const w = this.pageWidth(), pages = [];
    for (let i = 1; i <= this.count; i++) {
      const [pw, ph] = this.size(i);
      pages.push(div().id(`page-${i}`).flex_none().w(w).h(w * ph / pw).bg("#ffffff").rounded(3).shadow_md().overflow_hidden()
        .when(this.rendered.has(i), el => el.child(image(`${this.cache.rel}/p${i}.png`).size_full())));
    }
    if (this.total > this.count) pages.push(div().py(8).text_size(12).text_color(t.dim).child(`Showing the first ${MAX_PAGES} of ${this.total} pages`));
    // The pages are the scroll area's direct children, so scroll_to_item can bring one into view.
    const view = this.v.size.width - (this.thumbs ? 136 : 0);
    const doc = v_flex().id("pdf-scroll").flex_1().h_full().min_w(0).overflow_scroll().track_scroll(this.scroll)
      .when(w + 2 * PAD <= view, el => el.items_center()).gap(GAP).py(PAD).px(PAD)
      .on_pinch((e, cx) => this.setZoom(this.zoom * (1 + e.delta), cx))
      .children(pages);
    return v_flex().size_full()
      .when(Boolean(this.finding), el => el.child(this.findBar(t)))
      .child(h_flex().flex_1().min_h(0).when(Boolean(this.thumbs), el => el.child(this.thumbList(t))).child(doc));
  }

  status(t) {
    const left = [];
    if (this.count) left.push(div().text_color(t.muted).child(`Page ${this.page} of ${this.total}`));
    if (this.title) left.push(div().max_w(260).truncate().child(this.title));
    if (this.cache) left.push(div().child(fmtBytes(this.cache.size)));
    if (this.pumping) left.push(div().child(`Rendering ${this.rendered.size}/${this.count}`));
    const right = [];
    if (this.count) {
      right.push(iconButton(t, "pdf-thumbs-toggle", "mods/viewer/icons/outline.svg", this.thumbs ? "Hide pages" : "Show pages", cx => { this.thumbs = !this.thumbs; cx.notify(); }, 20));
      right.push(iconButton(t, "pdf-find", "mods/viewer/icons/search.svg", "Find (⌘F)", cx => this.openFind(cx), 20));
      right.push(iconButton(t, "pdf-copy", "mods/viewer/icons/copy.svg", "Copy this page's text", cx => this.copyPage(cx), 20), sep(t));
      right.push(chip(t, "zoom-out", "−", cx => this.setZoom(this.zoom / 1.2, cx)));
      right.push(div().w(40).text_center().child(`${Math.round(this.zoom * 100)}%`));
      right.push(chip(t, "zoom-in", "+", cx => this.setZoom(this.zoom * 1.2, cx)));
      right.push(chip(t, "zoom-fit", "Fit", cx => this.setZoom(1, cx), this.zoom === 1));
      right.push(sep(t));
    }
    return { left, right };
  }
}

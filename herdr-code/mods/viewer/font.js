// Fonts as a sample sheet and glyph grid, drawn by font-sheet.swift (CoreText) into a PNG in the cache.
// The helper is compiled on first use into .bin/, and again whenever its source is newer.
import { div, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { exec, appHome, theme, window } from "herdr";
import { exists } from "fs/promises";
import { fmtBytes, chip, message, sep, cacheFor } from "./util.js";
import { stat } from "./sys.js";

const WIDTH = 900;

async function helper() {
  const dir = `${appHome()}/mods/viewer`, bin = `${dir}/.bin/font-sheet`, src = `${dir}/font-sheet.swift`;
  const st = await stat("%m", [src, bin]).catch(() => null);
  const [s, b] = (st?.stdout ?? "").trim().split("\n").map(Number);
  if (await exists(bin) && b >= s) return bin;
  if (window()?.platform !== "macos") throw new Error("Font sheets are drawn with macOS's CoreText, so they need a Mac");
  await exec("mkdir", ["-p", `${dir}/.bin`]);
  const r = await exec("swiftc", ["-O", src, "-o", bin], { timeout: 300000 });
  if (r.code !== 0) throw new Error("Couldn't build the font previewer (needs the Xcode command line tools)");
  return bin;
}

export class FontKind {
  constructor(v) {
    this.v = v;
    this.face = 0;
  }

  async load(cx) {
    try {
      if (this.v.on) throw new Error("Fonts on other machines can't be previewed");
      this.progress = "Preparing preview…";
      cx.notify();
      const bin = await helper();
      const cache = await cacheFor(this.v.path);
      this.bytes = cache.size;
      const fg = theme().foreground.slice(0, 7);
      const name = `sheet-${this.face}-${fg.slice(1)}.png`;
      const r = await exec(bin, [this.v.path, `${cache.abs}/${name}`, fg, String(WIDTH), "2", String(this.face)], { timeout: 60000 });
      const info = JSON.parse(r.stdout.trim().split("\n").pop() || "{}");
      if (info.error) throw new Error(info.error);
      this.info = info;
      this.fg = fg;
      this.src = `${cache.rel}/${name}`;
      this.v.pictureAdded();
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      this.progress = null;
      cx.notify();
    }
  }

  // A theme switch needs the sheet drawn again in the new text color.
  tick(cx, n, shown) {
    if (!shown || !this.src || this.reloading || theme().foreground.slice(0, 7) === this.fg) return false;
    this.reloading = true;
    cx.spawn(async cx => { await this.load(cx); this.reloading = false; });
    return false;
  }

  setFace(i, cx) {
    this.face = i;
    this.src = null;
    cx.spawn(async cx => this.load(cx));
  }

  body(t) {
    if (this.error) return message(t, "Can't preview this font", this.error);
    if (!this.src) return message(t, this.progress ?? "Loading…");
    const i = this.info, w = Math.min(WIDTH, this.v.size.width - 32), h = i.height / i.width * w;
    return div().id("font-sheet").size_full().overflow_y_scrollbar()
      .child(v_flex().w_full().items_center().py(28).gap(18)
        .child(v_flex().w(w).px(24).gap(4)
          .child(div().text_size(22).text_color(t.foreground).child(i.family))
          .child(div().text_size(12.5).text_color(t.muted).child([i.style, i.version].filter(Boolean).join(" · "))))
        .child(image(this.src).w(w).h(h).flex_none()));
  }

  status(t) {
    const left = [div().child("Font")];
    if (this.info) left.push(div().child(this.info.full), div().child(`${this.info.glyphs.toLocaleString()} glyphs`));
    if (this.bytes != null) left.push(div().child(fmtBytes(this.bytes)));
    const right = [];
    const faces = this.info?.faces ?? [];
    if (faces.length > 1) right.push(h_flex().gap(2).items_center().children(faces.slice(0, 8).map((f, i) =>
      chip(t, `face-${i}`, f, cx => this.setFace(i, cx), i === this.face))), sep(t));
    return { left, right };
  }
}

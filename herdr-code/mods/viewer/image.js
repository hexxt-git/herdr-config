import { div, svg, image, PathBuilder, Background } from "gpui-kit";
import { h_flex } from "gpui-base";
import { exec, readTextFile, settings, appHome, notify } from "herdr";
import { exists } from "fs/promises";
import { extOf, kindOf, cacheFor, fmtBytes, chip, iconButton, message, sep } from "./util.js";

// GPUI decodes these itself; the rest become PNG through sips (HEIC, TIFF, camera RAW, PSD, ...)
// or, when sips can't, ffmpeg (JPEG XL, QOI, EXR, DDS, ...).
const NATIVE = ["png", "apng", "jpg", "jpeg", "jfif", "pjpeg", "gif", "webp", "bmp", "svg", "ico"];
const OPAQUE = ["jpg", "jpeg", "jfif", "pjpeg", "bmp", "raw", "dng", "cr2", "cr3", "nef", "nrw", "arw", "srf", "orf", "rw2", "raf", "pef", "srw", "x3f"];

async function convert(path, dest) {
  const sips = await exec("sips", ["-s", "format", "png", path, "--out", dest], { timeout: 60000 }).catch(() => null);
  if (sips?.code === 0 && await exists(dest)) return;
  const ff = await exec("ffmpeg", ["-v", "error", "-y", "-i", path, "-frames:v", "1", dest], { timeout: 60000 }).catch(e => ({ code: 1, stderr: String(e) }));
  if (ff.code !== 0 || !(await exists(dest))) throw new Error(ff.stderr.trim().split("\n").pop() || "Can't decode this image");
}
const rect = () => PathBuilder.fill().move_to("0%", "0%").line_to("100%", "0%").line_to("100%", "100%").line_to("0%", "100%").close().build();

export class ImageKind {
  constructor(v) {
    this.v = v;
    this.ext = extOf(v.path);
    this.zoom = null;
  }

  async load(cx) {
    const { path } = this.v;
    try {
      if (this.v.on) throw new Error("Images on other machines can't be shown yet");
      const cache = await cacheFor(path);
      this.bytes = cache.size;
      const native = NATIVE.includes(this.ext), name = native ? `image.${this.ext === "apng" ? "png" : this.ext}` : "image.png";
      const dest = `${cache.abs}/${name}`;
      if (!(await exists(dest))) {
        if (native) {
          const r = await exec("cp", [path, dest]);
          if (r.code !== 0) throw new Error(r.stderr.trim() || "Can't read this image");
        } else await convert(path, dest);
      }
      if (this.ext === "svg") {
        const text = await readTextFile(path) ?? "";
        const vb = /viewBox\s*=\s*["']\s*[-\d.]+[\s,]+[-\d.]+[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
        const w = /\bwidth\s*=\s*["']([\d.]+)(px)?["']/i.exec(text), h = /\bheight\s*=\s*["']([\d.]+)(px)?["']/i.exec(text);
        this.w = Number(w?.[1] ?? vb?.[1] ?? 512); this.h = Number(h?.[1] ?? vb?.[2] ?? 512);
      } else {
        const r = await exec("sips", ["-g", "pixelWidth", "-g", "pixelHeight", dest]);
        this.w = Number(/pixelWidth: (\d+)/.exec(r.stdout)?.[1]);
        this.h = Number(/pixelHeight: (\d+)/.exec(r.stdout)?.[1]);
        if (!this.w || !this.h) throw new Error("Can't read this image's size");
      }
      this.src = this.base = `${cache.rel}/${name}`;
      this.v.pictureAdded();
      this.cache = cache;
      this.size0 = [this.w, this.h];
      this.rot = 0;
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
    this.findSiblings(cx);
  }

  // The other images in this folder, in Finder's order, for ← / →.
  findSiblings(cx) {
    const dir = this.v.path.slice(0, this.v.path.lastIndexOf("/"));
    cx.spawn(async cx => {
      const r = await exec("ls", ["-1", dir]).catch(() => null);
      if (!r || r.code !== 0) return;
      const names = r.stdout.split("\n").filter(n => n && !n.startsWith(".") && kindOf(n) === "image");
      names.sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: "base" }));
      this.siblings = names.map(n => `${dir}/${n}`);
      cx.notify();
    });
  }

  step(by, cx) {
    const list = this.siblings ?? [];
    const i = list.indexOf(this.v.path);
    if (i < 0 || list.length < 2) return;
    this.v.showFile(list[(i + by + list.length) % list.length], cx);
  }

  rotate(cx) {
    if (!this.cache || this.ext === "svg" || this.rotating) return;
    const rot = (this.rot + 90) % 360;
    this.rotating = true;
    cx.spawn(async cx => {
      try {
        let src = this.base;
        if (rot) {
          const dest = `${this.cache.abs}/rot${rot}.png`;
          if (!(await exists(dest))) {
            const r = await exec("sips", ["-s", "format", "png", "-r", String(rot), `${appHome()}/${this.base}`, "--out", dest]);
            if (r.code !== 0) throw new Error(r.stderr.trim());
          }
          src = `${this.cache.rel}/rot${rot}.png`;
        }
        this.rot = rot;
        this.src = src;
        this.v.pictureAdded();
        [this.w, this.h] = rot % 180 ? [this.size0[1], this.size0[0]] : this.size0;
        this.zoom = null; this.px = this.py = 0;
      } catch (e) {
        notify({ title: "Couldn't rotate this image", body: String(e?.message ?? e), level: "error" });
      } finally {
        this.rotating = false;
        cx.notify();
      }
    });
  }

  // Puts the picture itself (as PNG) on the clipboard, as Preview's Copy does.
  copy(cx) {
    if (!this.cache) return;
    cx.spawn(async () => {
      let png = `${appHome()}/${this.src}`;
      if (!png.endsWith(".png")) {
        png = `${this.cache.abs}/copy.png`;
        if (!(await exists(png))) await exec("sips", ["-s", "format", "png", `${appHome()}/${this.src}`, "--out", png]).catch(() => {});
      }
      const r = await exec("osascript", ["-e", `set the clipboard to (read (POSIX file ${JSON.stringify(png)}) as «class PNGf»)`]).catch(() => null);
      notify(r?.code === 0 ? { title: "Image copied", timeout: 1500 } : { title: "Couldn't copy this image", level: "error" });
    });
  }

  // Reads the pixel under a click while picking, copies it as #rrggbb and keeps it in the status bar.
  pick(x, y, cx) {
    const z = this.zoom ?? this.fit(), at = this.place(z);
    const u = Math.floor((x - at.x) / z), v = Math.floor((y - at.y) / z);
    if (u < 0 || v < 0 || u >= this.w || v >= this.h) return;
    cx.spawn(async cx => {
      const src = `${appHome()}/${this.src}`;
      const r = await exec("sh", ["-c", 'ffmpeg -v error -i "$1" -vf "crop=1:1:$2:$3,format=rgb24" -frames:v 1 -f rawvideo - | xxd -p', "pick", src, String(u), String(v)]).catch(() => null);
      const hex = r?.stdout.trim().slice(0, 6);
      if (!hex || hex.length < 6) return notify({ title: "Couldn't read that pixel", level: "error" });
      this.picked = `#${hex}`;
      exec("sh", ["-c", 'printf %s "$1" | pbcopy', "copy", this.picked]).catch(() => {});
      notify({ title: `Copied ${this.picked}`, timeout: 1500 });
      cx.notify();
    });
  }

  setPicking(on, cx) {
    this.picking = on && this.ext !== "svg";
    cx.notify();
  }

  fit() {
    const { width, height } = this.v.size;
    if (!width || !this.w) return 1;
    return Math.min(1, (width - 48) / this.w, (height - 48) / this.h);
  }

  // Where the image's top-left sits in the viewport, for zoom z and pan (px, py) from centered.
  place(z) {
    const { width, height } = this.v.size, dw = this.w * z, dh = this.h * z;
    // Smaller than the view: centered. Larger: it may move until a 24px margin shows at either edge.
    const clampAxis = (pan, d, view) => {
      if (d <= view) return 0;
      const limit = (d - view) / 2 + 24;
      return Math.max(-limit, Math.min(limit, pan));
    };
    const px = clampAxis(this.px ?? 0, dw, width), py = clampAxis(this.py ?? 0, dh, height);
    this.px = px; this.py = py;
    return { x: (width - dw) / 2 + px, y: (height - dh) / 2 + py, dw, dh };
  }

  // Zooms to z keeping the image point under (ax, ay) where it is; no anchor means the center.
  setZoom(z, cx, ax, ay) {
    const { width, height } = this.v.size;
    const old = this.zoom ?? this.fit();
    const next = z === null ? null : Math.min(32, Math.max(0.02, z));
    if (next === null) { this.px = this.py = 0; }
    else {
      const at = this.place(old);
      ax ??= width / 2; ay ??= height / 2;
      const u = (ax - at.x) / old, v = (ay - at.y) / old;
      const nx = ax - u * next, ny = ay - v * next;
      this.px = nx - (width - this.w * next) / 2;
      this.py = ny - (height - this.h * next) / 2;
    }
    this.zoom = next;
    cx.notify();
  }

  local(e) {
    const s = settings().zoom || 1;
    return e.local_position ? [e.local_position.x / s, e.local_position.y / s] : [undefined, undefined];
  }

  pan(dx, dy, cx) {
    if (this.zoom === null) return;
    this.px = (this.px ?? 0) + dx;
    this.py = (this.py ?? 0) + dy;
    cx.notify();
  }

  command(c, cx) {
    const z = this.zoom ?? this.fit();
    if (c === "zoom-in") this.setZoom(z * 1.25, cx);
    else if (c === "zoom-out") this.setZoom(z / 1.25, cx);
    else if (c === "fit") this.setZoom(null, cx);
    else if (c === "actual-size") this.setZoom(1, cx);
    else if (c === "next") this.step(1, cx);
    else if (c === "previous") this.step(-1, cx);
    else if (c === "rotate") this.rotate(cx);
    else if (c === "copy") this.copy(cx);
  }

  key(e, cx) {
    const z = this.zoom ?? this.fit();
    if (e.keystroke === "cmd-c") return this.copy(cx);
    if (e.key === "r" && !e.modifiers?.platform) return this.rotate(cx);
    if (e.key === "i" && !e.modifiers?.platform) return this.setPicking(!this.picking, cx);
    if (e.key === "escape" && this.picking) return this.setPicking(false, cx);
    // Fitted, ← / → go through the folder; zoomed in, the arrows pan.
    if (this.zoom === null && (e.key === "left" || e.key === "right")) return this.step(e.key === "left" ? -1 : 1, cx);
    if (e.key === "=" || e.key === "+") this.setZoom(z * 1.25, cx);
    else if (e.key === "-") this.setZoom(z / 1.25, cx);
    else if (e.key === "0") this.setZoom(null, cx);
    else if (e.key === "1") this.setZoom(1, cx);
    else if (["left", "right", "up", "down"].includes(e.key)) {
      const step = 60;
      this.pan(e.key === "left" ? step : e.key === "right" ? -step : 0, e.key === "up" ? step : e.key === "down" ? -step : 0, cx);
    }
  }

  body(t) {
    if (this.error) return message(t, "Can't show this image", this.error);
    if (!this.src) return message(t, "Loading…");
    const z = this.zoom ?? this.fit(), at = this.place(z);
    const checker = !OPAQUE.includes(this.ext);
    const s = () => settings().zoom || 1;
    // Events go to a transparent layer over the picture, so their local position is measured from the
    // view's corner even when the picture under the pointer is larger than the view.
    const input = div().id("image-input").absolute().top(0).left(0).size_full()
      .when(this.zoom !== null && !this.picking, el => el.cursor_grab())
      .when(Boolean(this.picking), el => el.cursor_crosshair())
      .on_pinch((e, cx) => { const [x, y] = this.local(e); this.setZoom((this.zoom ?? this.fit()) * (1 + e.delta), cx, x, y); })
      .on_scroll_wheel((e, cx) => {
        const [x, y] = this.local(e);
        if (e.modifiers?.platform || e.modifiers?.control) {
          const dy = e.delta_lines ? e.delta_lines.y * 40 : e.delta.y / s();
          this.setZoom((this.zoom ?? this.fit()) * Math.exp(dy / 300), cx, x, y);
        } else this.pan(e.delta.x / s(), e.delta.y / s(), cx);
      })
      .on_mouse_down("left", (e, cx) => {
        if (this.picking) { const [x, y] = this.local(e); return this.pick(x, y, cx); }
        if (e.click_count === 2) {
          const [x, y] = this.local(e);
          return this.setZoom(this.zoom === null ? 1 : null, cx, x, y);
        }
        this.dragFrom = { x: e.position.x / s(), y: e.position.y / s() };
      })
      .on_window_mouse_move((e, cx) => {
        if (!this.dragFrom) return;
        if (e.pressed_button !== "left") { this.dragFrom = null; return; }
        const x = e.position.x / s(), y = e.position.y / s();
        this.pan(x - this.dragFrom.x, y - this.dragFrom.y, cx);
        this.dragFrom = { x, y };
      })
      .on_window_mouse_up("left", () => { this.dragFrom = null; });
    return div().id("image-view").relative().size_full().overflow_hidden()
      .child(div().absolute().left(at.x).top(at.y).w(at.dw).h(at.dh).shadow_md()
        .when(checker, el => el.bg(t.background).child(globalThis.window.paint_path(rect(), Background.checkerboard(`${t.foreground}14`, 8)).absolute().top(0).left(0).size_full()))
        .child(image(this.src).absolute().top(0).left(0).size_full()))
      .child(input);
  }

  status(t) {
    const left = [];
    if (this.w) left.push(div().child(`${this.w} × ${this.h}`));
    left.push(div().child(this.ext.toUpperCase()));
    if (this.bytes) left.push(div().child(fmtBytes(this.bytes)));
    const list = this.siblings ?? [], i = list.indexOf(this.v.path);
    if (i >= 0 && list.length > 1) left.push(div().child(`${i + 1} of ${list.length}`));
    const right = [];
    if (this.src) {
      const z = this.zoom ?? this.fit();
      if (list.length > 1) right.push(
        iconButton(t, "image-prev", "mods/viewer/icons/chevron-left.svg", "Previous image (←)", cx => this.step(-1, cx), 20),
        iconButton(t, "image-next", "mods/viewer/icons/chevron-right.svg", "Next image (→)", cx => this.step(1, cx), 20), sep(t));
      if (this.picked) right.push(h_flex().id("image-picked").gap(6).items_center().cursor_pointer().hover(s => s.text_color(t.foreground))
        .tooltip("Copy colour").accessibility_label(`Picked colour ${this.picked}, click to copy`)
        .on_click(() => exec("sh", ["-c", 'printf %s "$1" | pbcopy', "copy", this.picked]).then(() => notify({ title: `Copied ${this.picked}`, timeout: 1200 })).catch(() => {}))
        .child(div().size(10).rounded(3).bg(this.picked).border_1().border_color(t.border))
        .child(this.picked));
      if (this.ext !== "svg") right.push(div().id("image-pick").size(20).flex_none().flex().items_center().justify_center().rounded(6).cursor_pointer()
        .text_color(this.picking ? t.foreground : t.muted).when(Boolean(this.picking), el => el.bg(t.selected)).hover(s => s.bg(t.hover).text_color(t.foreground))
        .tooltip(this.picking ? "Stop picking (Esc)" : "Pick a colour (I)").accessibility_label(`Colour picker ${this.picking ? "on" : "off"}`)
        .on_click((_e, cx) => this.setPicking(!this.picking, cx))
        .child(svg("mods/viewer/icons/pipette.svg").size(14)));
      if (this.ext !== "svg") right.push(iconButton(t, "image-rotate", "mods/viewer/icons/rotate-cw.svg", "Rotate (R)", cx => this.rotate(cx), 20));
      right.push(iconButton(t, "image-copy", "mods/viewer/icons/copy.svg", "Copy image (⌘C)", cx => this.copy(cx), 20), sep(t));
      right.push(chip(t, "zoom-out", "−", cx => this.setZoom(z / 1.25, cx)).accessibility_label("Zoom out"));
      right.push(div().w(40).text_center().child(`${Math.round(z * 100)}%`));
      right.push(chip(t, "zoom-in", "+", cx => this.setZoom(z * 1.25, cx)).accessibility_label("Zoom in"));
      right.push(chip(t, "zoom-fit", "Fit", cx => this.setZoom(null, cx), this.zoom === null));
      right.push(chip(t, "zoom-100", "1:1", cx => this.setZoom(1, cx), this.zoom === 1));
      right.push(sep(t));
    }
    return { left, right };
  }
}

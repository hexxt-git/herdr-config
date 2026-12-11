// Binary files as offset · hex · text rows, 16 bytes a row, read 64 KB at a time as rows scroll in.
import { div, uniform_list } from "gpui-kit";
import { v_flex, h_flex, Scrollbar } from "gpui-base";
import { exec, settings, notify } from "herdr";
import { fmtBytes, message } from "./util.js";

const WIDTH = 16, CHUNK = 65536, ROWS_PER_CHUNK = CHUNK / WIDTH;

export class HexKind {
  constructor(v) {
    this.v = v;
    this.chunks = new Map();
    this.want = new Set();
  }

  async load(cx) {
    const { path, on } = this.v;
    try {
      const st = await exec("stat", ["-f", "%z", path], { on });
      if (st.code !== 0) throw new Error("This file is no longer available");
      this.bytes = Number(st.stdout.trim());
      const f = await exec("file", ["-b", path], { on }).catch(() => null);
      const what = f?.stdout.trim().split(",")[0];
      this.what = !what || what === "data" ? "Binary data" : what;
      await this.fetch(0);
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
  }

  async fetch(n) {
    this.chunks.set(n, null);
    const r = await exec("xxd", ["-p", "-c", "256", "-s", String(n * CHUNK), "-l", String(CHUNK), this.v.path], { on: this.v.on });
    const hex = r.stdout.replace(/\s+/g, "");
    const bytes = new Uint8Array(hex.length / 2);
    for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
    this.chunks.set(n, bytes);
  }

  tick(cx) {
    if (!this.want.size) return false;
    const todo = [...this.want].filter(n => !this.chunks.has(n));
    this.want.clear();
    if (todo.length) cx.spawn(async cx => { for (const n of todo) await this.fetch(n); cx.notify(); });
    return false;
  }

  row(i) {
    const n = Math.floor(i / ROWS_PER_CHUNK), chunk = this.chunks.get(n);
    if (!chunk) { if (!this.chunks.has(n)) this.want.add(n); return null; }
    return chunk.subarray((i % ROWS_PER_CHUNK) * WIDTH, (i % ROWS_PER_CHUNK + 1) * WIDTH);
  }

  key(e) {
    if (e.keystroke === "cmd-c" && this.sel != null) {
      const b = this.row(this.sel);
      if (!b) return;
      const text = [...b].map(x => x.toString(16).padStart(2, "0")).join(" ");
      exec("sh", ["-c", 'printf %s "$1" | pbcopy', "copy", text]).then(() => notify({ title: "Row copied as hex", timeout: 1200 })).catch(() => {});
    }
  }

  body(t) {
    if (this.error) return message(t, "Can't read this file", this.error);
    if (this.bytes === undefined) return message(t, "Loading…");
    if (!this.bytes) return message(t, "Empty file");
    const s = settings(), count = Math.ceil(this.bytes / WIDTH);
    const digits = Math.max(8, this.bytes.toString(16).length);
    const list = uniform_list("hex-rows", count, i => String(i), range => {
      const out = [];
      for (let i = range.start; i < range.end; i++) {
        const b = this.row(i), on = this.sel === i;
        const hex = [], text = [];
        for (let j = 0; j < WIDTH; j++) {
          const x = b?.[j];
          hex.push(x === undefined ? "  " : x.toString(16).padStart(2, "0"));
          text.push(x === undefined ? " " : x >= 32 && x < 127 ? String.fromCharCode(x) : "·");
        }
        out.push(h_flex().h(22).w_full().px(16).gap(24).items_center().when(on, el => el.bg(t.selected))
          .child(div().flex_none().text_color(t.dim).child((i * WIDTH).toString(16).padStart(digits, "0")))
          .child(div().flex_none().text_color(b ? t.foreground : t.dim).child(b ? `${hex.slice(0, 8).join(" ")}  ${hex.slice(8).join(" ")}` : "…"))
          .child(div().flex_none().text_color(t.muted).child(text.join(""))));
      }
      return out;
    }).h(Math.max(0, this.v.size.height - 8)).w_full().on_item_click((key, cx) => { this.sel = Number(key); cx.notify(); });
    return div().relative().size_full().pt(8).font_family(s.font_family).text_size(12.5)
      .child(list)
      .child(Scrollbar.vertical("hex-rows").absolute().top(0).left(0).right(0).bottom(0));
  }

  status(t) {
    const left = [div().max_w(320).truncate().child(this.what ?? "Binary file")];
    if (this.bytes != null) left.push(div().child(`${fmtBytes(this.bytes)} · ${this.bytes.toLocaleString()} bytes`));
    if (this.sel != null) left.push(div().child(`Offset 0x${(this.sel * WIDTH).toString(16)}`));
    return { left, right: [] };
  }
}

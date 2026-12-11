// Archives as a folder tree, listed and unpacked with bsdtar (zip, tar and its compressions, 7z, iso,
// xar/pkg, cpio, and rar where it can). A single compressed file (.gz, .xz…) offers its contents.
// Opening an entry unpacks just that file into the cache and shows it in a new tab.
import { div, svg, uniform_list } from "gpui-kit";
import { v_flex, h_flex, Scrollbar, InputState, Input } from "gpui-base";
import { exec, run, notify, settings } from "herdr";
import { extOf, baseName, fmtBytes, chip, message, cacheFor, searchBox } from "./util.js";

const ROW = 26;
const LINE = /^(\S)\S*\s+\d+\s+\S+\s+\S+\s+(\d+)\s+(\w{3}\s+\d+\s+[\d:]+)\s(.*)$/;

export class ArchiveKind {
  constructor(v) {
    this.v = v;
    this.open = new Set([""]);
    this.query = "";
    this.filter = InputState.new({ placeholder: "Filter files" });
    this.filter.on("change", (_e, cx) => { this.query = this.filter.value().trim().toLowerCase(); this.rows = null; cx.notify(); });
  }

  close() {
    this.filter.release();
  }

  async load(cx) {
    const { path, on } = this.v;
    try {
      if (on) throw new Error("Archives on other machines can't be opened here");
      const st = await exec("stat", ["-f", "%z", path]);
      this.bytes = Number(st.stdout.trim());
      const r = await exec("bsdtar", ["-tvf", path], { timeout: 120000 });
      if (r.code !== 0) {
        if (/Unrecognized archive format/.test(r.stderr) && ["gz", "bz2", "xz", "zst", "lz4", "z"].includes(extOf(path))) {
          this.single = baseName(path).replace(/\.[^.]+$/, "");
          return;
        }
        throw new Error(r.stderr.trim().replace(/^bsdtar:\s*/, "") || "Couldn't read this archive");
      }
      this.build(r.stdout);
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
  }

  // A tree of { name, path, dir, size, date, kids } from the listing; folders only implied by
  // their files are made up along the way.
  build(listing) {
    const root = { name: "", path: "", dir: true, kids: new Map(), size: 0 };
    let files = 0, total = 0;
    for (const line of listing.split("\n")) {
      const m = LINE.exec(line);
      if (!m) continue;
      const dir = m[1] === "d", full = m[4].replace(/\/$/, "");
      if (!full || full === ".") continue;
      const parts = full.replace(/^\.\//, "").split("/");
      let node = root;
      parts.forEach((part, i) => {
        const last = i === parts.length - 1;
        let kid = node.kids.get(part);
        if (!kid) {
          kid = { name: part, path: parts.slice(0, i + 1).join("/"), member: last ? m[4].replace(/\/$/, dir ? "/" : "") : null, dir: !last || dir, kids: new Map(), size: 0 };
          node.kids.set(part, kid);
        }
        if (last) {
          kid.member = m[4];
          kid.date = m[3].replace(/\s+/g, " ");
          if (!dir) { kid.size = Number(m[2]); files++; total += kid.size; }
        }
        node = kid;
      });
    }
    const sum = n => { if (n.dir) n.size = [...n.kids.values()].reduce((a, k) => a + sum(k), 0); return n.size; };
    sum(root);
    this.root = root;
    this.files = files;
    this.total = total;
    // One top folder holding everything: open it.
    if (root.kids.size === 1) { const only = [...root.kids.values()][0]; if (only.dir) this.open.add(only.path); }
  }

  visible() {
    if (this.rows) return this.rows;
    const rows = [], q = this.query;
    const sorted = n => [...n.kids.values()].sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, undefined, { numeric: true }));
    const walk = (n, depth) => {
      for (const k of sorted(n)) {
        if (q) {
          if (!k.dir && k.path.toLowerCase().includes(q)) rows.push({ node: k, depth: 0, flat: true });
          if (k.dir) walk(k, depth);
          continue;
        }
        rows.push({ node: k, depth });
        if (k.dir && this.open.has(k.path)) walk(k, depth + 1);
      }
    };
    walk(this.root, 0);
    return (this.rows = rows);
  }

  toggle(node, cx) {
    if (this.open.has(node.path)) this.open.delete(node.path); else this.open.add(node.path);
    this.rows = null;
    cx.notify();
  }

  // Unpacks one entry into the cache and opens it in its own tab.
  openEntry(node, cx) {
    if (node.dir) return this.toggle(node, cx);
    cx.spawn(async cx => {
      try {
        const cache = await cacheFor(this.v.path);
        const dest = `${cache.abs}/files`;
        await exec("mkdir", ["-p", dest]);
        const r = await exec("bsdtar", ["-xf", this.v.path, "-C", dest, "--", node.member], { timeout: 120000 });
        if (r.code !== 0) throw new Error(r.stderr.trim().replace(/^bsdtar:\s*/, ""));
        const out = `${dest}/${node.member.replace(/^\.\//, "")}`;
        run("tab.new", { mod: "viewer", name: node.name, props: { path: out } });
      } catch (e) {
        notify({ title: "Couldn't open that file", body: String(e?.message ?? e), level: "error" });
      }
      cx.notify();
    });
  }

  openSingle(cx) {
    cx.spawn(async cx => {
      try {
        const cache = await cacheFor(this.v.path);
        const out = `${cache.abs}/${this.single}`;
        const r = await exec("sh", ["-c", 'bsdcat "$1" > "$2"', "unpack", this.v.path, out], { timeout: 120000 });
        if (r.code !== 0) throw new Error(r.stderr.trim());
        run("tab.new", { mod: "viewer", name: this.single, props: { path: out } });
      } catch (e) {
        notify({ title: "Couldn't decompress this file", body: String(e?.message ?? e), level: "error" });
      }
      cx.notify();
    });
  }

  // Unpacks everything into a new folder beside the archive, named after it.
  extractAll(cx) {
    const dir = this.v.path.slice(0, this.v.path.lastIndexOf("/"));
    const stem = baseName(this.v.path).replace(/(\.tar)?\.[^.]+$/i, "");
    cx.spawn(async cx => {
      let dest = `${dir}/${stem}`;
      for (let n = 2; (await exec("test", ["-e", dest])).code === 0; n++) dest = `${dir}/${stem} ${n}`;
      await exec("mkdir", ["-p", dest]);
      const r = await exec("bsdtar", ["-xf", this.v.path, "-C", dest], { timeout: 600000 });
      if (r.code !== 0) notify({ title: "Extraction failed", body: r.stderr.trim().replace(/^bsdtar:\s*/, ""), level: "error" });
      else notify({ title: "Extracted", body: dest.replace(/^\/Users\/[^/]+/, "~"), timeout: 3000 });
      cx.notify();
    });
  }

  key(e, cx) {
    const k = e.keystroke;
    if (k === "cmd-f") return this.filter.focus();
    if (k === "escape" && this.query) { this.filter.set_value(""); this.query = ""; this.rows = null; cx.notify(); return; }
    const rows = this.visible(), i = rows.findIndex(r => r.node === this.sel);
    if (k === "down" || k === "up") { const n = rows[Math.max(0, Math.min(rows.length - 1, i + (k === "down" ? 1 : -1)))]; if (n) { this.sel = n.node; cx.notify(); } return; }
    if (!this.sel) return;
    if (k === "enter") this.openEntry(this.sel, cx);
    else if (k === "right" && this.sel.dir && !this.open.has(this.sel.path)) this.toggle(this.sel, cx);
    else if (k === "left" && this.sel.dir && this.open.has(this.sel.path)) this.toggle(this.sel, cx);
  }

  body(t) {
    if (this.error) return message(t, "Can't open this archive", this.error);
    if (this.single) return v_flex().size_full().items_center().justify_center().gap(10)
      .child(div().text_size(13).text_color(t.muted).child("Compressed file"))
      .child(div().text_size(12).text_color(t.dim).child(`Holds ${this.single}`))
      .child(chip(t, "open-single", "Open contents", cx => this.openSingle(cx)));
    if (!this.root) return message(t, "Loading…");
    const rows = this.visible(), s = settings();
    const list = uniform_list("archive-rows", rows.length, i => rows[i].node.path, range => {
      const out = [];
      for (let i = range.start; i < range.end; i++) {
        const { node, depth, flat } = rows[i], on = node === this.sel;
        out.push(h_flex().h(ROW).w_full().pl(12 + depth * 16).pr(16).gap(8).items_center().when(on, el => el.bg(t.selected))
          .child(div().w(12).flex_none().flex().items_center().justify_center().text_color(t.dim)
            .when(node.dir, el => el.child(svg(`mods/viewer/icons/chevron-${this.open.has(node.path) ? "down" : "right"}.svg`).size(11))))
          .child(svg(`mods/viewer/icons/${node.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(node.dir ? t.muted : t.dim))
          .child(div().flex_1().min_w(0).truncate().text_color(t.foreground).child(flat ? node.path : node.name))
          .child(div().w(80).flex_none().text_right().text_color(t.dim).child(fmtBytes(node.size)))
          .child(div().w(110).flex_none().text_right().text_color(t.dim).child(node.date ?? "")));
      }
      return out;
    }).h(Math.max(0, this.v.size.height - 36)).w_full().on_item_click((key, cx) => {
      const row = rows.find(r => r.node.path === key);
      if (!row) return;
      if (this.press?.count === 2 || (row.node.dir && this.sel === row.node)) this.openEntry(row.node, cx);
      this.sel = row.node;
      cx.notify();
    });
    const toolbar = h_flex().h(36).flex_none().px(10).gap(8).items_center().border_b(1).border_color(t.border)
      .child(searchBox(t, "archive-filter", "Filter files (⌘F)", this.filter, Input.new(this.filter), Boolean(this.query)))
      .child(div().flex_1())
      .when(Boolean(this.sel && !this.sel.dir), el => el.child(chip(t, "archive-open", "Open", cx => this.openEntry(this.sel, cx))))
      .child(chip(t, "archive-extract", "Extract all", cx => this.extractAll(cx)));
    return v_flex().size_full().text_size(12.5)
      .child(toolbar)
      .child(div().id("archive-list").relative().flex_1().min_h(0)
        .on_mouse_down("left", e => { this.press = { count: e.click_count }; })
        .child(list)
        .child(Scrollbar.vertical("archive-rows").absolute().top(0).left(0).right(0).bottom(0))
        .when(this.query && !rows.length, el => el.child(div().absolute().top(24).left(0).right(0).text_center().text_color(t.dim).child("No files match"))));
  }

  status(t) {
    const kind = /\.(tar\.\w+|tgz|tbz2?|txz|tzst)$/i.test(this.v.path) ? "TAR" : extOf(this.v.path).toUpperCase();
    const left = [div().child(this.single ? "Compressed file" : `${kind || "Archive"} archive`)];
    if (this.root) left.push(div().child(`${this.files.toLocaleString()} file${this.files === 1 ? "" : "s"}`), div().child(`${fmtBytes(this.total)} unpacked`));
    if (this.bytes != null) left.push(div().child(`${fmtBytes(this.bytes)} packed`));
    return { left, right: [] };
  }
}

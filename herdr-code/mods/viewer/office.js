// Office files as read-only previews: textutil (macOS) or pandoc for documents, unzip for the XML inside
// spreadsheets and slides, and the preview picture iWork files carry.
import { div, image } from "gpui-kit";
import { v_flex, h_flex, TextView } from "gpui-base";
import { exec } from "herdr";
import { extOf, fmtBytes, chip, message, sep, cacheFor } from "./util.js";
import { CsvKind } from "./csv.js";
import { stat, imageSize } from "./sys.js";

const TO_HTML = `if command -v textutil >/dev/null; then textutil -convert html -stdout "$1"
elif command -v pandoc >/dev/null; then pandoc -t html "$1"
else echo "Install pandoc to preview documents" >&2; exit 1; fi`;

const NAMES = {
  docx: "Word document", doc: "Word document", wordml: "Word document", rtf: "Rich text", rtfd: "Rich text",
  odt: "OpenDocument text", webarchive: "Web archive", xlsx: "Excel workbook", xlsm: "Excel workbook",
  pptx: "PowerPoint deck", pages: "Pages document", numbers: "Numbers spreadsheet", key: "Keynote deck",
};

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unxml = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) =>
  e[0] === "#" ? String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e] ?? m);
const texts = xml => [...xml.matchAll(/<(?:\w+:)?t(?:\s[^>]*)?>([^<]*)<\/(?:\w+:)?t>/g)].map(m => unxml(m[1])).join("");

async function unzip(path, member, on) {
  const r = await exec("unzip", ["-p", path, member], { on, timeout: 60000 });
  if (r.code !== 0) throw new Error(`Couldn't read ${member} inside this file`);
  return r.stdout;
}

// The right preview for the file's type. Called with `new`, so it returns the instance.
export function OfficeKind(v) {
  const ext = extOf(v.path);
  if (ext === "xlsx" || ext === "xlsm") return new SheetKind(v);
  if (ext === "pptx") return new SlidesKind(v);
  if (ext === "pages" || ext === "numbers" || ext === "key") return new PreviewKind(v);
  return new DocKind(v);
}

// textutil's HTML to Markdown: paragraphs much larger than the body text become headings, bullet
// paragraphs become list items, bold and italic carry over. Tables arrive as plain paragraphs.
export function htmlToMarkdown(html) {
  const sizes = {};
  for (const m of html.matchAll(/p\.(\w+)\s*\{[^}]*?font:[^;}]*?([\d.]+)px/g)) sizes[m[1]] = Number(m[2]);
  const paras = [...html.matchAll(/<(p|h[1-6]|li)\b([^>]*)>([\s\S]*?)<\/\1>/g)];
  const count = {};
  for (const p of paras) { const s = sizes[/class="(\w+)"/.exec(p[2])?.[1]]; if (s) count[s] = (count[s] ?? 0) + 1; }
  const body = Number(Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0]) || 12;
  const out = [];
  let prevList = false;
  for (const [, tag, attrs, inner] of paras) {
    let text = inner.split(/(<[^>]+>)/).map(part => {
      if (!part.startsWith("<")) return unxml(part).replace(/[\t\u00a0]+/g, " ").replace(/([\\`*_[\]#<>|])/g, "\\$1");
      const t = /^<\/?(\w+)/.exec(part)?.[1]?.toLowerCase();
      if (t === "b" || t === "strong") return "**";
      if (t === "i" || t === "em") return "*";
      if (t === "br") return "  \n";
      return "";
    }).join("").replace(/\*\*\s*\*\*/g, "").trim();
    if (!text || text === "**" || text === "*") continue;
    const size = sizes[/class="(\w+)"/.exec(attrs)?.[1]] ?? body;
    const bullet = /^([\u2022\u25e6\u25aa\u25cf\u25cb\u25a0\u2013-])\s*/.exec(text);
    const level = tag[0] === "h" ? Number(tag[1]) : size >= body * 1.8 ? 1 : size >= body * 1.4 ? 2 : size >= body * 1.2 ? 3 : 0;
    let line;
    if (level) line = `${"#".repeat(level)} ${text.replace(/^\*\*(.*)\*\*$/s, "$1")}`;
    else if (bullet || tag === "li") line = `- ${bullet ? text.slice(bullet[0].length) : text}`;
    else line = text;
    const isList = line.startsWith("- ");
    out.push((out.length ? (isList && prevList ? "\n" : "\n\n") : "") + line);
    prevList = isList;
  }
  return out.join("");
}

class DocKind {
  constructor(v) {
    this.v = v;
    this.ext = extOf(v.path);
  }

  async load(cx) {
    const { path, on } = this.v;
    try {
      const st = await stat("%z", [path], { on }).catch(() => null);
      this.bytes = st?.code === 0 ? Number(st.stdout.trim()) : null;
      const r = await exec("sh", ["-c", TO_HTML, "html", path], { on, timeout: 60000 });
      if (r.code !== 0) throw new Error(r.stderr.trim() || "Couldn't read this document");
      this.markdown = htmlToMarkdown(r.stdout) || "*This document has no text*";
      this.words = this.markdown.replace(/[#*\\-]/g, " ").match(/\S+/g)?.length ?? 0;
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
  }

  body(t) {
    if (this.error) return message(t, "Can't preview this document", this.error);
    if (this.markdown === undefined) return message(t, "Loading\u2026");
    return readable("doc-text", this.markdown);
  }

  status() {
    const left = [div().child(NAMES[this.ext] ?? "Document")];
    if (this.words !== undefined) left.push(div().child(`${this.words.toLocaleString()} words`));
    if (this.bytes != null) left.push(div().child(fmtBytes(this.bytes)));
    left.push(div().child("Preview, read-only"));
    return { left, right: [] };
  }
}

// A page-width column of selectable Markdown.
function readable(id, markdown) {
  return div().id(`${id}-scroll`).size_full().overflow_y_scrollbar()
    .child(h_flex().w_full().justify_center().px(32).py(40)
      .child(div().w_full().max_w(720).text_size(14.5).child(TextView.markdown(id, markdown).selectable(true))));
}

class SheetKind extends CsvKind {
  async load(cx) {
    const { path, on } = this.v;
    try {
      const st = await stat("%z", [path], { on }).catch(() => null);
      this.bytes = st?.code === 0 ? Number(st.stdout.trim()) : null;
      const shared = await unzip(path, "xl/sharedStrings.xml", on).catch(() => "");
      this.strings = [...shared.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => texts(m[1]));
      const book = await unzip(path, "xl/workbook.xml", on);
      const rels = await unzip(path, "xl/_rels/workbook.xml.rels", on);
      const target = Object.fromEntries([...rels.matchAll(/<Relationship\b[^>]*>/g)].map(m => [
        /\bId="([^"]+)"/.exec(m[0])?.[1], /\bTarget="([^"]+)"/.exec(m[0])?.[1]]));
      this.sheets = [...book.matchAll(/<sheet\b[^>]*>/g)].map(m => {
        const t = target[/\br:id="([^"]+)"/.exec(m[0])?.[1]] ?? "";
        return { name: unxml(/\bname="([^"]*)"/.exec(m[0])?.[1] ?? "Sheet"), file: t.startsWith("/") ? t.slice(1) : `xl/${t}` };
      });
      if (!this.sheets.length) throw new Error("This workbook has no sheets");
      await this.openSheet(this.sheetIndex ?? 0, cx);
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
  }

  async openSheet(i, cx) {
    this.sheetIndex = i;
    this.readonly = "Excel preview, read-only";
    this.format = "Excel";
    const xml = await unzip(this.v.path, this.sheets[i].file, this.v.on);
    const rows = [];
    let n = 0;
    for (const m of xml.matchAll(/<row\b[^>]*?(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const r = Number(/\br="(\d+)"/.exec(m[0])?.[1]) || rows.length + 1;
      const row = [];
      for (const c of (m[1] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = /\br="([A-Z]+)\d+"/.exec(c[1])?.[1];
        const col = ref ? [...ref].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
        const type = /\bt="(\w+)"/.exec(c[1])?.[1], body = c[2] ?? "";
        const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
        row[col] = type === "s" ? this.strings[Number(v)] ?? "" : type === "inlineStr" ? texts(body) : type === "b" ? (v === "1" ? "TRUE" : "FALSE") : unxml(v ?? "");
      }
      rows[r - 1] = Array.from(row, x => x ?? "");
      if (++n % 2000 === 0) await cx.sleep(1);
    }
    const out = Array.from(rows, r => r ?? []);
    if (!out.length) out.push([]);
    this.sort = null;
    this.setRows(out);
  }

  extraStatus(t) {
    if (!this.sheets || this.sheets.length < 2) return [];
    return [h_flex().gap(2).items_center().children(this.sheets.slice(0, 8).map((s, i) => chip(t, `sheet-${i}`, s.name,
      cx => cx.spawn(async cx => { await this.openSheet(i, cx); cx.notify(); }), i === this.sheetIndex))), sep(t)];
  }
}

class SlidesKind {
  constructor(v) {
    this.v = v;
  }

  async load(cx) {
    const { path, on } = this.v;
    try {
      const st = await stat("%z", [path], { on }).catch(() => null);
      this.bytes = st?.code === 0 ? Number(st.stdout.trim()) : null;
      const list = await exec("unzip", ["-Z1", path], { on });
      const files = list.stdout.split("\n").filter(f => /^ppt\/slides\/slide\d+\.xml$/.test(f))
        .sort((a, b) => Number(/(\d+)\.xml/.exec(a)[1]) - Number(/(\d+)\.xml/.exec(b)[1]));
      const parts = [];
      for (const [i, f] of files.entries()) {
        const xml = await unzip(path, f, on);
        const paras = [...xml.matchAll(/<a:p>([\s\S]*?)<\/a:p>/g)].map(m => texts(m[1]).trim()).filter(Boolean);
        const esc = paras.map(p => p.replace(/([*_`#>\\[\]])/g, "\\$1"));
        parts.push(`### ${i + 1}. ${esc[0] ?? "Untitled slide"}${esc.length > 1 ? `\n\n${esc.slice(1).join("\n\n")}` : ""}`);
      }
      this.count = files.length;
      this.markdown = parts.join("\n\n---\n\n") || "*No slides*";
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
  }

  body(t) {
    if (this.error) return message(t, "Can't preview this deck", this.error);
    if (this.markdown === undefined) return message(t, "Loading…");
    return readable("slides-text", this.markdown);
  }

  status() {
    const left = [div().child(NAMES.pptx), div().child(`${this.count ?? 0} slides`)];
    if (this.bytes != null) left.push(div().child(fmtBytes(this.bytes)));
    left.push(div().child("Text only"));
    return { left, right: [] };
  }
}

// iWork files are bundles of protobuf data, but carry a picture of the first page.
class PreviewKind {
  constructor(v) {
    this.v = v;
  }

  async load(cx) {
    const { path } = this.v;
    try {
      if (this.v.on) throw new Error("Previews of files on other machines aren't supported");
      const cache = await cacheFor(path);
      this.bytes = cache.size;
      const list = await exec("unzip", ["-Z1", path]);
      const name = list.stdout.split("\n").find(f => /^(preview|QuickLook\/Thumbnail)\.(jpg|png)$/i.test(f));
      if (!name) throw new Error("This file has no preview picture");
      const out = `${cache.abs}/preview.${extOf(name)}`;
      await exec("sh", ["-c", 'unzip -p "$1" "$2" > "$3"', "unzip", path, name, out]);
      [this.w, this.h] = await imageSize(out) ?? [800, 600];
      this.src = `${cache.rel}/preview.${extOf(name)}`;
      this.v.pictureAdded();
    } catch (e) {
      this.error = String(e?.message ?? e);
    } finally {
      cx.notify();
    }
  }

  body(t) {
    if (this.error) return message(t, "Can't preview this file", this.error);
    if (!this.src) return message(t, "Loading…");
    const { width, height } = this.v.size, s = Math.min((width - 64) / this.w, (height - 64) / this.h, 1);
    return v_flex().size_full().items_center().justify_center()
      .child(image(this.src).w(this.w * s).h(this.h * s).rounded(4).border_1().border_color(t.border));
  }

  status() {
    const left = [div().child(NAMES[extOf(this.v.path)]), div().child("First page preview")];
    if (this.bytes != null) left.push(div().child(fmtBytes(this.bytes)));
    return { left, right: [] };
  }
}

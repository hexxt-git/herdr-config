// Markdown as a list of blocks, Notion style. Parsing keeps each block's source (`raw`) and the
// blank lines before it (`blank`), so a document that is only read serializes back byte for byte;
// a block someone edited (`edited`) is written fresh from its fields.

let seq = 0;
export const newId = () => `blk${++seq}`;

export const LIST = ["bullet", "number", "todo"];
export const TEXTUAL = ["p", "h", "bullet", "number", "todo", "quote"];

export function block(type, fields = {}) {
  return { id: newId(), type, text: "", indent: 0, edited: true, blank: null, ...fields };
}

const START = [
  /^\s*(```|~~~)/, /^#{1,6}\s/, /^\s*([-*_])(\s*\1){2,}\s*$/, /^\s*[-*+]\s+/, /^\s*\d+[.)]\s+/, /^\s*>/, /^\s*\|/,
];
const startsBlock = line => START.some(r => r.test(line));
const indentOf = s => Math.floor(s.replace(/\t/g, "  ").length / 2);

export function parse(src) {
  const eol = src.endsWith("\n");
  const lines = (eol ? src.slice(0, -1) : src).split("\n");
  const blocks = [];
  let i = 0, blank = 0;
  const push = (b, start) => {
    b.raw = lines.slice(start, i).join("\n");
    b.blank = blank;
    b.edited = false;
    blocks.push(b);
    blank = 0;
  };
  if (lines[0] === "---") {
    const end = lines.indexOf("---", 1);
    if (end > 0) { i = end + 1; push(block("raw", { text: lines.slice(0, i).join("\n"), front: true }), 0); }
  }
  while (i < lines.length) {
    const line = lines[i], start = i;
    let m;
    if (line.trim() === "") { blank++; i++; continue; }
    if ((m = /^(\s*)(```|~~~)\s*([\w+#.-]*)/.exec(line))) {
      let j = i + 1;
      while (j < lines.length && !lines[j].trim().startsWith(m[2])) j++;
      const text = lines.slice(i + 1, j).join("\n");
      i = Math.min(j + 1, lines.length);
      push(block("code", { text, lang: m[3] || "", fence: m[2] }), start);
    } else if ((m = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line))) {
      i++;
      push(block("h", { level: m[1].length, text: m[2] }), start);
    } else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      i++;
      push(block("divider"), start);
    } else if ((m = /^(\s*)[-*+]\s+\[([ xX])\]\s?(.*)$/.exec(line))) {
      i++;
      push(block("todo", { indent: indentOf(m[1]), checked: m[2] !== " ", text: continuation(lines, i, m[3], n => (i = n)) }), start);
    } else if ((m = /^(\s*)[-*+]\s+(.*)$/.exec(line))) {
      i++;
      push(block("bullet", { indent: indentOf(m[1]), text: continuation(lines, i, m[2], n => (i = n)) }), start);
    } else if ((m = /^(\s*)(\d+)[.)]\s+(.*)$/.exec(line))) {
      i++;
      push(block("number", { indent: indentOf(m[1]), start: Number(m[2]), text: continuation(lines, i, m[3], n => (i = n)) }), start);
    } else if (/^\s*>/.test(line)) {
      while (i < lines.length && /^\s*>/.test(lines[i])) i++;
      push(block("quote", { text: lines.slice(start, i).map(l => l.replace(/^\s*>\s?/, "")).join("\n") }), start);
    } else if (/^\s*\|/.test(line) || /^\s*<[a-zA-Z!/]/.test(line)) {
      while (i < lines.length && lines[i].trim() !== "") i++;
      push(block("raw", { text: lines.slice(start, i).join("\n") }), start);
    } else {
      i++;
      while (i < lines.length && lines[i].trim() !== "" && !startsBlock(lines[i])) i++;
      push(block("p", { text: lines.slice(start, i).join("\n") }), start);
    }
  }
  return { blocks, trailing: blank, eol };
}

// Lines indented under a list item (not themselves list items) belong to its text.
function continuation(lines, i, first, done) {
  const parts = [first];
  while (i < lines.length && /^\s{2,}\S/.test(lines[i]) && !/^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) parts.push(lines[i++].trim());
  done(i);
  return parts.join("\n");
}

export function numberOf(blocks, index) {
  const b = blocks[index];
  let n = 0, start = b.start ?? 1;
  for (let i = index; i >= 0; i--) {
    const x = blocks[i];
    if (x.type === "number" && x.indent === b.indent) { n++; if (x.start !== undefined) start = x.start; continue; }
    if (LIST.includes(x.type) && x.indent > b.indent) continue;
    break;
  }
  return start + n - 1;
}

export function toMarkdown(b, number) {
  const pad = "  ".repeat(b.indent ?? 0), cont = text => text.split("\n").join(`\n${pad}  `);
  switch (b.type) {
    case "h": return `${"#".repeat(b.level ?? 1)} ${b.text}`;
    case "bullet": return `${pad}- ${cont(b.text)}`;
    case "number": return `${pad}${number}. ${cont(b.text)}`;
    case "todo": return `${pad}- [${b.checked ? "x" : " "}] ${cont(b.text)}`;
    case "quote": return b.text.split("\n").map(l => `> ${l}`.trimEnd()).join("\n");
    case "code": return `${b.fence ?? "```"}${b.lang ?? ""}\n${b.text}\n${b.fence ?? "```"}`;
    case "divider": return "---";
    default: return b.text;
  }
}

export function serialize(doc) {
  const { blocks } = doc;
  const out = blocks.map((b, i) => {
    const prev = blocks[i - 1];
    const blank = b.blank ?? (prev && LIST.includes(prev.type) && LIST.includes(b.type) ? 0 : i === 0 ? 0 : 1);
    const sep = i === 0 ? "\n".repeat(blank) : "\n" + "\n".repeat(blank);
    return sep + (b.edited ? toMarkdown(b, b.type === "number" ? numberOf(blocks, i) : 0) : b.raw);
  }).join("");
  return out + "\n".repeat(doc.trailing ?? 0) + (doc.eol ? "\n" : "");
}

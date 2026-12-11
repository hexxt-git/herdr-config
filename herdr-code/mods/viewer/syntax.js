// Syntax colours for views the mod draws itself (diffs, blame), from Prism's tokenizer, in the code
// editor's palette. A file is tokenized whole, so comments and strings spanning lines colour correctly,
// then split into lines of { text, color } pieces.
import Prism from "./prism.js";

const BY_EXT = {
  js: "javascript", mjs: "javascript", cjs: "javascript", jsx: "jsx", ts: "typescript", mts: "typescript", cts: "typescript", tsx: "tsx",
  json: "json", jsonc: "json", json5: "json5", jsonl: "json", webmanifest: "json", geojson: "json",
  sh: "bash", bash: "bash", zsh: "bash", ksh: "bash", fish: "bash", env: "bash", command: "bash",
  py: "python", pyi: "python", rs: "rust", go: "go", c: "c", h: "c", m: "c", cc: "cpp", cpp: "cpp", cxx: "cpp", hpp: "cpp", hh: "cpp", mm: "cpp",
  java: "java", kt: "kotlin", kts: "kotlin", gradle: "kotlin", swift: "swift", rb: "ruby", rake: "ruby", gemspec: "ruby", php: "php",
  sql: "sql", psql: "sql", yml: "yaml", yaml: "yaml", toml: "toml", ini: "ini", cfg: "ini", conf: "ini", properties: "ini",
  md: "markdown", mdx: "markdown", markdown: "markdown", diff: "diff", patch: "diff",
  html: "markup", htm: "markup", xhtml: "markup", xml: "markup", svg: "markup", plist: "markup", vue: "markup", svelte: "markup", astro: "markup",
  css: "css", scss: "scss", sass: "scss", less: "less", pcss: "css", graphql: "graphql", gql: "graphql", lua: "lua", cs: "csharp",
  nix: "nix", zig: "zig", ex: "elixir", exs: "elixir", hs: "haskell", scala: "scala", sc: "scala", dart: "dart", r: "r",
  ps1: "powershell", proto: "protobuf", tf: "hcl", hcl: "hcl", vim: "vim", tex: "latex",
};
const BY_NAME = { dockerfile: "docker", containerfile: "docker", makefile: "makefile", gnumakefile: "makefile", justfile: "makefile",
  ".zshrc": "bash", ".bashrc": "bash", ".profile": "bash", ".gitconfig": "ini", ".editorconfig": "ini", ".npmrc": "ini" };

export function grammarFor(path) {
  const name = (path ?? "").split("/").pop().toLowerCase();
  if (BY_NAME[name]) return BY_NAME[name];
  if (/^\.env(\.|$)/.test(name)) return "bash";
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  const lang = BY_EXT[ext];
  return lang && Prism.languages[lang] ? lang : null;
}

// Prism token types (and aliases) to the editor's syntax colours.
export function palette(t) {
  return {
    keyword: t.ansi5, "control-flow": t.ansi5, module: t.ansi5, rule: t.ansi5, atrule: t.ansi5, important: t.ansi5, selector: t.ansi5, tag: t.ansi5, directive: t.ansi5,
    string: t.ansi2, char: t.ansi2, "template-string": t.ansi2, "attr-value": t.ansi2, url: t.ansi2, regex: t.ansi2, inserted: t.ansi2,
    comment: t.dim, prolog: t.dim, doctype: t.dim, cdata: t.dim, shebang: t.dim,
    function: t.ansi4, "function-variable": t.ansi4, method: t.ansi4, title: t.ansi4, macro: t.ansi4,
    "class-name": t.ansi3, builtin: t.ansi3, namespace: t.ansi3, "attr-name": t.ansi3, property: t.ansi6, key: t.ansi6, variable: t.ansi6,
    number: t.ansi1, boolean: t.ansi1, constant: t.ansi6, symbol: t.ansi6, entity: t.ansi6, deleted: t.ansi1,
    punctuation: null, operator: null,
  };
}

function colorOf(token, colors) {
  const aliases = token.alias ? (Array.isArray(token.alias) ? token.alias : [token.alias]) : [];
  for (const name of [...aliases, token.type]) if (colors[name] !== undefined) return colors[name];
  return undefined;
}

// Lines of pieces for `text`. Over `limit` characters it gives up (null), to keep long files fast.
export function highlightLines(text, lang, t, limit = 400000) {
  if (!lang || text.length > limit) return null;
  let tokens;
  try { tokens = Prism.tokenize(text, Prism.languages[lang]); }
  catch { return null; }
  const colors = palette(t);
  const lines = [[]];
  const emit = (s, color) => {
    const parts = s.split("\n");
    parts.forEach((p, i) => {
      if (i) lines.push([]);
      if (p) lines[lines.length - 1].push({ text: p, color });
    });
  };
  const walk = (list, inherited) => {
    for (const tok of list) {
      if (typeof tok === "string") { emit(tok, inherited); continue; }
      const own = colorOf(tok, colors);
      const color = own === undefined ? inherited : own ?? inherited;
      if (typeof tok.content === "string") emit(tok.content, color);
      else walk(Array.isArray(tok.content) ? tok.content : [tok.content], color);
    }
  };
  walk(tokens, null);
  return lines;
}

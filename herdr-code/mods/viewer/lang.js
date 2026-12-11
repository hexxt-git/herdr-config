// Which highlighter a file gets, and what the status bar calls it. The editor only ships some
// grammars (bash, make, python, ruby, js, rust, go, c, cpp, java, scala, php, lua, sql, css, html,
// json, yaml, markdown); everything else borrows the closest one that reads well.

const BY_NAME = {
  ".zshrc": ["bash", "Zsh"], ".zshenv": ["bash", "Zsh"], ".zprofile": ["bash", "Zsh"], ".zlogin": ["bash", "Zsh"], ".zlogout": ["bash", "Zsh"],
  ".bashrc": ["bash", "Bash"], ".bash_profile": ["bash", "Bash"], ".bash_logout": ["bash", "Bash"], ".bash_aliases": ["bash", "Bash"], ".profile": ["bash", "Shell"],
  ".aliases": ["bash", "Shell"], ".functions": ["bash", "Shell"], ".exports": ["bash", "Shell"], ".inputrc": ["bash", "Readline"], ".tmux.conf": ["bash", "tmux"],
  ".gitconfig": ["bash", "Git Config"], ".gitignore": ["bash", "Ignore"], ".gitattributes": ["bash", "Git Attributes"], ".gitmodules": ["bash", "Git Config"],
  ".dockerignore": ["bash", "Ignore"], ".npmignore": ["bash", "Ignore"], ".prettierignore": ["bash", "Ignore"], ".eslintignore": ["bash", "Ignore"],
  ".npmrc": ["bash", "npm Config"], ".nvmrc": ["bash", "nvm"], ".editorconfig": ["bash", "EditorConfig"], ".curlrc": ["bash", "Config"], ".wgetrc": ["bash", "Config"],
  ".babelrc": ["json", "JSON"], ".eslintrc": ["json", "JSON"], ".prettierrc": ["json", "JSON"], ".swcrc": ["json", "JSON"],
  dockerfile: ["bash", "Dockerfile"], containerfile: ["bash", "Dockerfile"], makefile: ["make", "Makefile"], gnumakefile: ["make", "Makefile"],
  justfile: ["make", "Justfile"], procfile: ["bash", "Procfile"], brewfile: ["ruby", "Brewfile"], gemfile: ["ruby", "Gemfile"], rakefile: ["ruby", "Ruby"],
  podfile: ["ruby", "Podfile"], vagrantfile: ["ruby", "Ruby"], fastfile: ["ruby", "Ruby"], "gemfile.lock": ["yaml", "Lockfile"], "yarn.lock": ["yaml", "Lockfile"],
  "cmakelists.txt": ["bash", "CMake"], "go.mod": ["go", "Go Module"], "go.sum": ["txt", "Go Checksums"], "cargo.lock": ["yaml", "Lockfile"],
  license: ["txt", "License"], "license.md": ["markdown", "Markdown"], codeowners: ["bash", "CODEOWNERS"],
};

const BY_EXT = {
  sh: ["bash", "Shell"], bash: ["bash", "Bash"], zsh: ["bash", "Zsh"], ksh: ["bash", "Shell"], fish: ["bash", "Fish"], command: ["bash", "Shell"], tool: ["bash", "Shell"],
  env: ["bash", "Environment"], ini: ["bash", "INI"], cfg: ["bash", "Config"], conf: ["bash", "Config"], properties: ["bash", "Properties"], service: ["bash", "systemd"],
  toml: ["yaml", "TOML"], yml: ["yaml", "YAML"], yaml: ["yaml", "YAML"], lock: ["yaml", "Lockfile"],
  js: ["js", "JavaScript"], mjs: ["js", "JavaScript"], cjs: ["js", "JavaScript"], jsx: ["js", "JavaScript JSX"],
  ts: ["js", "TypeScript"], mts: ["js", "TypeScript"], cts: ["js", "TypeScript"], tsx: ["js", "TypeScript JSX"], "d.ts": ["js", "TypeScript Declarations"],
  json: ["json", "JSON"], jsonc: ["json", "JSON with Comments"], json5: ["json", "JSON5"], jsonl: ["json", "JSON Lines"], ndjson: ["json", "JSON Lines"], webmanifest: ["json", "JSON"], geojson: ["json", "GeoJSON"],
  py: ["python", "Python"], pyi: ["python", "Python Stub"], pyw: ["python", "Python"], ipynb: ["json", "Jupyter Notebook"],
  rb: ["ruby", "Ruby"], rake: ["ruby", "Ruby"], gemspec: ["ruby", "Ruby"], erb: ["html", "ERB"],
  rs: ["rust", "Rust"], go: ["go", "Go"], c: ["c", "C"], h: ["c", "C Header"], cc: ["cpp", "C++"], cpp: ["cpp", "C++"], cxx: ["cpp", "C++"], hpp: ["cpp", "C++ Header"], hh: ["cpp", "C++ Header"],
  m: ["c", "Objective-C"], mm: ["cpp", "Objective-C++"], java: ["java", "Java"], kt: ["java", "Kotlin"], kts: ["java", "Kotlin Script"], gradle: ["java", "Gradle"],
  scala: ["scala", "Scala"], sc: ["scala", "Scala"], swift: ["java", "Swift"], cs: ["java", "C#"], dart: ["java", "Dart"], groovy: ["java", "Groovy"], zig: ["rust", "Zig"],
  php: ["php", "PHP"], lua: ["lua", "Lua"], sql: ["sql", "SQL"], psql: ["sql", "SQL"],
  css: ["css", "CSS"], scss: ["css", "SCSS"], sass: ["css", "Sass"], less: ["css", "Less"], pcss: ["css", "PostCSS"],
  html: ["html", "HTML"], htm: ["html", "HTML"], xhtml: ["html", "XHTML"], xml: ["html", "XML"], plist: ["html", "Property List"], svg: ["html", "SVG"],
  vue: ["html", "Vue"], svelte: ["html", "Svelte"], astro: ["html", "Astro"], ejs: ["html", "EJS"], hbs: ["html", "Handlebars"],
  md: ["markdown", "Markdown"], mdx: ["markdown", "MDX"], markdown: ["markdown", "Markdown"],
  graphql: ["bash", "GraphQL"], gql: ["bash", "GraphQL"], proto: ["java", "Protocol Buffers"], tf: ["bash", "Terraform"], hcl: ["bash", "HCL"], nix: ["bash", "Nix"],
  diff: ["txt", "Diff"], patch: ["txt", "Diff"], log: ["txt", "Log"], txt: ["txt", "Plain Text"], text: ["txt", "Plain Text"], csv: ["txt", "CSV"], tsv: ["txt", "TSV"],
};

// A shebang names the interpreter of an extensionless script.
function shebang(text) {
  const m = /^#!\s*(?:\/usr\/bin\/env\s+(?:-S\s+)?)?(?:\S*\/)?(\w+)/.exec(text ?? "");
  if (!m) return null;
  const run = m[1];
  if (/^(ba|z|k|da|fi)?sh$/.test(run)) return ["bash", run === "zsh" ? "Zsh" : "Shell"];
  if (/^python/.test(run)) return ["python", "Python"];
  if (/^(node|bun|deno|tsx|ts-node)$/.test(run)) return ["js", "JavaScript"];
  if (run === "ruby") return ["ruby", "Ruby"];
  if (run === "php") return ["php", "PHP"];
  if (run === "lua") return ["lua", "Lua"];
  return null;
}

export function languageFor(path, text) {
  const name = path.split("/").pop().toLowerCase();
  if (BY_NAME[name]) return BY_NAME[name];
  if (/^\.env(\.|$)/.test(name)) return ["bash", "Environment"];
  if (/^dockerfile\./.test(name) || /\.dockerfile$/.test(name)) return ["bash", "Dockerfile"];
  if (/\.d\.ts$/.test(name)) return BY_EXT["d.ts"];
  // Unlisted dotfiles (".foorc") are almost always shell-like config.
  if (name.startsWith(".") && name.lastIndexOf(".") === 0) return BY_EXT[name.slice(1)] ?? shebang(text) ?? ["bash", "Config"];
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
  return BY_EXT[ext] ?? shebang(text) ?? ["txt", ext ? ext.toUpperCase() : "Plain Text"];
}

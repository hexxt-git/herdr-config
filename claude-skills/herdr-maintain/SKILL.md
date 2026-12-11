---
name: herdr-maintain
description: "Maintain the project logos in the Herdr desktop app's spaces sidebar: set, change, reset or debug the logo a space shows, and keep the custom logo sidebar working after Herdr updates. Use when the user runs /herdr-maintain or asks about Herdr space logos or icons. Only this job for now; for anything else in Herdr, read ~/.config/herdr-app/AGENTS.md instead."
---

# Herdr space logos

This skill has one job: the logos next to each space in the Herdr desktop sidebar.
Don't use it to change other parts of Herdr.

## How it is built

- **`~/.config/herdr-app/space-logos.json`** holds the person's settings. Edit this
  file first; most requests only need this. It maps a folder to a value:

  ```json
  {
    "_help": "…keep this note…",
    "~/Documents/code/work/acme-api": "apps/dashboard/public/favicon.svg",
    "~/Documents/code/personal/side-project": "~/Pictures/side-project.png",
    "~/Documents/code/work/website": "none"
  }
  ```

  - **Key:** a folder (`~` allowed). Use the project's git root (`git -C <dir> rev-parse --show-toplevel`).
    Keys starting with `_` are notes and are ignored.
  - **Value:** only one of these; anything else is reported as an error.
    - An image path: absolute, `~/…`, or relative to the key's folder. SVG, PNG, WebP,
      JPEG, GIF, ICO and ICNS all work.
    - `"none"`: the letter tile.
  - **No emoji or custom text.** The person doesn't want them: a space without a logo
    shows only its first letter. Don't suggest emoji or text as a fix.
  - **The `"~"` entry is exact:** it applies to the home space only, never to projects
    under home. Hand-made icons go in `~/.config/herdr-app/my-icons/`, never in
    Herdr's own `icons/`.
  - **Precedence:** the longest matching folder wins. An entry for a folder *above* a
    git repo yields to that repo's own logo; it only replaces the letter tile of repos
    that have no logo.
  - The sidebar re-reads the file every ~2 s. If the file is broken, the sidebar keeps
    the last good version and writes the reason to `space-logos.error` next to it. That
    file is removed once the JSON is valid again.
- **Order a space's mark comes from:**
  1. `space-logos.json`
  2. `.herdr/logo.svg|png` in the repo
  3. The repo's best favicon or logo, found automatically
  4. A neutral letter tile: a faint bordered square with the name's first letter in
     the space's color
- **Automatic search** (`score()` in `logos.js`):
  - Runs `find` to depth 5 in the git root. It prunes hidden folders, `node_modules`,
    `dist`, `build`, `out`, `storybook-static` and similar.
  - Ranks `favicon*` first, then `icon*` / `apple-touch-icon*`, then `logo*mark|square*`,
    then `logo*`.
  - Wide wordmarks and files under `admin`, `test`, `unused`, `keep` or `docs` rank lower.
  - Outside a repo it only looks at the folder itself and its
    `public|static|assets|resources|branding|images|icons` folders.
  - It skips `~` and spaces on other machines.
- **Cache:** `~/.config/herdr-app/space-logos/` holds a copy of each image (SVG as is,
  the rest as a 64 px PNG made with `sips`). Files are named by source path and
  modified time. It's safe to delete; it's rebuilt.
- **Code:** the mod `~/.config/herdr-app/mods/logo-side/` is a clone of Herdr's shipped
  `sheet-side` sidebar, used by the layout `layouts/herdr-logos.json` (a clone of `main`
  whose blocks point at `logo-side`).
  - `logos.js`: lookup, config, cache.
  - `spaces.js`:
    - `spaceMark()` draws a mark.
    - `rows()` fills `logoOf`.
    - `checkNew(cx)` runs the lookups and the menu's requests.
    - `logoRequest()` handles the menu's actions.
  - `menus.js`: the space right-click items "Choose logo…", "Use letter tile",
    "Use project logo" and "Edit logo settings". They set the shared state key
    `space.logo-request`; the sidebar then writes the JSON.

## Doing the job

1. Read `~/.config/herdr-app/space-logos.json` and see what the spaces are:
   `herdr-app ls` gives names and folders.
2. **Setting a logo:**
   - Find candidates with `find <root> -maxdepth 5 -iname 'favicon*' -o -iname 'logo*' -o -iname 'icon*'`
     (prune `node_modules`).
   - Look at the images (Read them) before choosing. Square marks read at 16 px;
     wordmarks don't.
   - Write the entry with a path relative to the repo when the file is in it.
3. Edit the JSON with the Edit/Write tools. Never use `sed`, `echo >`, heredocs or
   other shell writes.
4. **Verify:**
   - Wait ~3 s, then check that `~/.config/herdr-app/space-logos.error` does not exist.
   - Run `herdr-app shot <scratch>/shot.png` and look at the sidebar.
   - Say what you saw; don't claim a visual check you didn't make.
5. **If a logo looks wrong** (dark mark on the dark sidebar, blank SVG):
   - Pick another file, or set `"none"` for the letter tile.
   - SVGs that rely on CSS or `prefers-color-scheme` may draw blank. Use their PNG twin.

## Changing the code

- Only edit `mods/logo-side/` and `layouts/herdr-logos.json`. These are the person's
  own clones.
- Never edit `mods/sheet-side/`, `layouts/main.json`, `AGENTS.md` or the `.d.ts` files.
  Herdr replaces them on every start.
- Read `~/.config/herdr-app/AGENTS.md` (the mod rules) before changing code:
  - never keep a `cx`
  - background work goes through `cx.spawn` from the sidebar timer, not from `render`
  - `image()` paths are relative to `~/.config/herdr-app`
- After every change, run `herdr-app check ~/.config/herdr-app/mods/logo-side`. It must
  pass. Then check `herdr-app status` for errors and take a `herdr-app shot`.
- **After a Herdr update:**
  - The clones are never updated. If Herdr's own sidebar changed and the person wants
    the new behavior, make a fresh clone: `herdr-app do mod.clone '{"name":"sheet-side","as":"logo-side-new"}'`.
  - Port the logo code into it: copy `logos.js`, `spaceMark()`, the `rows()` /
    `checkNew()` / `logoRequest()` additions, and the menu items. Point the layout at
    the new mod, check, then remove the old folder.
- If the person is on another layout, `herdr-app do layout.switch '{"name":"herdr-logos"}'`
  brings the logo sidebar back.

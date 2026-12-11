# herdr-logos

A dark, borderless take on Herdr's main layout where every space shows its project's logo. The
sidebar lists spaces grouped by folder, with agents and the dev servers your terminals started
underneath. On the right sits a stack of side panels: Files, Changes, open PRs, Claude/Codex
account usage, and a nutrition tracker. Clicking a file opens it in a tab: a code editor, a Notion-style
Markdown editor, or a viewer for images, PDFs, tables, archives, fonts, SQLite and video.

![herdr-logos](preview.png)

## What you see

Left to right:

- **Sidebar**, 278 px (folds to a 76 px rail on macOS, 44 px elsewhere), on the theme's `chrome` (`#0a0a0a`).
  - Top row, 46 px: room for the macOS window buttons, then the fold button. Without window buttons, a
    "Search or run" field (opens the palette) takes the row.
  - **Spaces**: one row per space, 28 px. Each row has a 16 px project logo (or a faint letter tile), the
    name, and only what's unusual about its git state: the repo name when the space is named differently,
    the branch unless it's `main`/`master`, and ahead/behind arrows. Spaces in `~/Documents/code/<group>/…`
    sit under a foldable `<group>` heading, with home on top and "other" last. A worktree's space nests
    under its main checkout with a branch icon. Other machines get their own headings.
  - **Agents**: a heading with the count, then agents grouped by status (Needs you, Working, Done, Idle,
    with Idle folded) or by space. A row shows the program icon, space and task, age, and a status mark.
    Helpers (sub-agents) hang under their parent with tree lines.
  - **Servers**: TCP listeners started from Herdr terminals, each with its project logo, tool name
    (vite, next.js, uvicorn, postgres, …) and ports, plus an open-in-browser arrow. Docker containers a
    terminal started are listed too.
  - Footer, 35 px: the machine picker and a settings gear.
- **Tab row**, 46 px: rounded tabs (35 px tall, 9 px top corners) whose active tab is fused to the sheet
  below. Tabs show the program icon and the agent's live title, a status mark, and a close button.
  Overflowing tabs fade out and collapse into a count chip. On the right, toggles for each side panel.
- **Sheet**: the shown tab's panes on `#0f0f0f` with 11 px rounded corners, a 32 px header per pane
  (program, folder, branch), a 1 px `accent` (`#407ed6`) focus line, and a 0.15 veil over unfocused panes.
- **Side panels**, 326 px column (280–900), 8 px apart, each 11 px rounded; any combination, in any order.

Theme `hexxt-theme`: background `#0f0f0f`, chrome `#0a0a0a`, foreground `#fafafa`, accent `#407ed6`,
borders `#ffffff18`. `hexxt-ayu` is the same structure in Ayu Dark colours. Light appearance uses `paper`.
Menus, toasts, the confirm card and Settings are near-black cards (`#050505`, `#ffffff22` hairline, 14 px
corners for menus, 20 px for cards) drawn without Herdr's frame. Settings and the confirm card dim the
app behind them more than Herdr's own backdrop does.

## How it behaves

- **Agent status**: working shows a spinner; blocked shows a red "Needs you" pill (a warning icon on the
  rail) and a dot on the space and tab; done shows a filled dot until you look; idle shows a hollow ring.
- **Notifications** slide down from the top edge as a 560 px banner with the program's icon. Several stack
  as a deck. A banner leaves after 40 s or once you focus what it's about; hovering holds it, and a click
  runs its action.
- **Spaces**: click to switch, drag to reorder within a group, right-click for rename, worktrees, colour,
  logo (choose a file, letter tile, project logo, edit the settings file) and close.
- **Logos** come from `space-logos.json` (folder → image or `"none"`), then `.herdr/logo.svg|png`, then the
  repo's best favicon/icon/logo, then a letter tile. The file is re-read every 2 s.
- **Tabs**: drag to reorder, double-click to rename, the mouse wheel steps through them. New tabs go last.
  Closing a tab with unsaved file edits or a running program asks first, also on ⌘W.
- **Side panels**: toggled from the tab row. Drag a panel's top-centre grip onto another to swap them.
  Files follows the focused pane's folder and marks git changes. Changes lists uncommitted files with a
  diff and a commit box. PRs runs `gh pr list`. Accounts reads `ccswap list --json` (click an account,
  then Switch). Nutrition reads the meal tracker's API, by day or week.
- **File tabs**: one click opens a temporary (italic) tab, replaced by the next click; a double-click or
  an edit keeps it. ⌘S saves. Video plays in a terminal tab with a floating control bar.
- ⌘B folds the sidebar (bold in Markdown). ⌘, opens the custom Settings.

## Built from

- `layouts/herdr-logos.json`: a clone of `main`. Root row: `sidebar` column (`sidebar-top`, a
  `sidebar-lists` column of `spaces` and `agents`, `sidebar-footer`, all the `logo-side` mod with
  `props.part`) and `work` column (`tabs` = `logo-tabs`, `work-body` row of `sheet-left-margin`, `sheet`,
  `sheet-right-margin`, then `work-bottom`). `sheet` holds `main` (tab block, header `sheet-pane`, floating
  `video-bar`) and the `panel` column (`p-files` `files-grip`, `p-ccswap` `ccswap-watch`, `p-meals` `meals`,
  `p-changes` `changes-grip`, `p-prs` `open-prs`, each `props.bare`). Root sets `terminal_menu: my-menu`,
  `toast: my-toast`, `titlebar: none`. Layout options: pane gaps, sidebar button, space marks, helpers.
- Mods:
  - `logo-side` (clone of `sheet-side`): `spaces.js`, `agents.js`, `servers.js` + pure `detect.js`
    (tested by `detect.test.mjs`), `logos.js`, `menus.js`, `sidebar.js`.
  - `logo-tabs`: tab row, panel toggles and order (`panels.open` in its store), `logo-tabs.close` and
    `logo-tabs.sidebar` key commands.
  - `files-grip`, `changes-grip`, `open-prs`, `ccswap-watch`, `meals`: side panels sharing `grip.js`
    (shared state `panel.drag` / `panel.swap`).
  - `viewer` (file tabs, one kind per file type) and `video-bar`, talking to `viewer/herdr-video`
    through `viewer/.state/video/<terminal>.json` and a FIFO.
  - `my-toast`, `my-confirm`, `my-menu`, `my-new-menu`, `my-settings` (a copy of Herdr's settings screen).
  - `my-scrim`: a 32% black frameless window under Settings and the confirm card, deepening Herdr's
    dialog backdrop. The dialog sets shared `scrim.token`, passes it in props and clears it on close;
    a scrim whose token is stale closes itself.
- Shipped mods it reuses: `sheet-pane`, `worktree`, `machine-add`, `agents` (sort menu), icons from
  `workspace-chrome`, `pane`, `tabs`, `files`, `changes`.
- `keys.json`: ⌘W and ⌘B for this layout, ⌘S/⌘B in the viewer, ⌘, for Settings.
  `programs.json`: names the video player "Video".
- Programs it runs: `git`, `lsof`, `ps`, `find`, `sips`, `open`; optionally `gh` (PRs), `docker`
  (Servers), `~/.local/bin/ccswap` (Accounts), `ffmpeg`/`ffprobe`/`ffplay` (audio, video), `pdftoppm`/
  `pdfinfo`/`pdftotext` (PDF), `bsdtar` (archives), `sqlite3`, `textutil`, `swiftc` (font previews).

## Watch out

- **What it reaches**: Nutrition fetches from the URL in `~/.config/meal-tracker/api.json` (the
  [meal tracker bot](https://github.com/hexxt-git/meal-tracking-bot)'s read-only API). Accounts runs
  `~/.local/bin/ccswap`. Servers reads every listening socket and the process table. Files and the viewer
  read anywhere you browse; the viewer writes only files you save, plus its cache in `mods/viewer/.cache/`.
- macOS first: `sips`, `textutil`, `open` and BSD `stat` are assumed. Remote spaces work for the lists,
  but file tabs on other machines are read-only and video plays only locally.
- Space groups assume projects live in `~/Documents/code/<group>/<project>` (`CODE_ROOT` in `spaces.js`).
- `my-settings` is a copy of Herdr's settings screen from 0.1.21: diff it against `frame/settings/main.js`
  after a Herdr update. It can't see which layout options need a missing mod.
- Mod commands (`logo-tabs.close`) reach shown copies only, so ⌘W is bound in `layout:herdr-logos`.
- A new mod folder without `mod.json` gets docked into the shown layout the moment Herdr sees it: write
  `mod.json` (`"place": "none"`) before `main.js`.
- Herdr's own toast frame can't move: `my-toast` closes it and reopens the notification as a frameless
  window, measuring the screen first. Menus and Settings reopen themselves frameless the same way.
- Virtual-list rows can't hold handlers, long synchronous JS gets stopped (yield with `cx.sleep(1)`),
  and saving a mod file reloads it without `close()`: the viewer restarts its timers from `render`.
- Herdr drops a Kitty image as wide as the terminal, so the video player keeps a column free each side.

## Done when

- `herdr-app check` passes for every mod in `mods/`, and `layout.switch {"name":"herdr-logos"}` shows the
  window above with no `layout.error`.
- A git repo with a `favicon.svg` shows that logo next to its space; `"none"` in `space-logos.json` turns
  it into a letter tile within 2 s.
- An agent reporting `blocked` shows "Needs you" in the agents list, a dot on its space and tab, and a
  banner at the top; focusing it dismisses the banner.
- `python3 -m http.server 5173` in a Herdr terminal appears under Servers as `http.server :5173`.
- Clicking a Markdown file in Files opens an italic tab with the block editor; typing un-italicises it,
  and ⌘W then asks before discarding.
- `node mods/logo-side/detect.test.mjs` passes.

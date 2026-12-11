# herdr-config

Herdr Code: my setup for [Herdr](https://herdr.dev), the desktop app for terminals and coding agents,
built to replace VS Code. Files open as editable tabs next to your agents: a code editor with Git blame
and diffs, a Notion-style Markdown editor, viewers for images, PDFs, tables, databases, archives and
video, and a Files panel with an explorer, source control, search and pull requests. Agents and dev
servers live in the sidebar, under each project's logo.

![Overview: spaces with project logos, agents by status, dev servers, side panels, a "needs you" banner](screenshots/overview.png)

| | |
| --- | --- |
| ![A Markdown file open in the block editor](screenshots/markdown.png) | ![An agent waiting for permission](screenshots/needs-you.png) |
| Files open as tabs: code editor, Notion-style Markdown, images, PDF, CSV, SQLite, archives, fonts, video | An agent that needs you is flagged in the sidebar, on its space and tab, and with a banner |
| ![The Changes view: commit box, unstaged files and the branch graph](screenshots/changes.png) | ![An image diff, swiping between the old and new icon](screenshots/image-diff.png) |
| Changes: commit, stage, stash, and a graph of the branches | Image diffs: side by side, a swipe slider, a fade, or a heat map of what changed |

![The custom Settings screen](screenshots/settings.png)

## What's in it

The layout is `herdr-code` (a clone of Herdr's main layout), in [`herdr-code/`](herdr-code). Its
[`RECIPE.md`](herdr-code/RECIPE.md) describes every part in detail.

- **Sidebar** (`logo-side`)
  - A sky behind its top that carries on behind the tab bar: soft, twisted colour streams over a sky lit
    by the sun's real elevation where you are, with the weather from wttr.in (clear, partly cloudy,
    cloudy, fog, rain, storm with lightning, snow). It repaints every few minutes and crossfades.
    "Sky: show every state" in the palette runs through them. The first version is kept in
    `logo-side/.sky-v1.js`.
  - Project logos: found automatically (favicon, icon, logo) or set per folder in `space-logos.json`.
  - Spaces grouped by the folder their project sits in (`~/code/work/api` under "work"), worktrees nested
    under their checkout, git branch and ahead/behind.
  - Agents grouped by status, with their helpers.
  - **Servers**: dev servers and Docker containers your terminals started, named by tool, with their ports.
- **Tab row** (`logo-tabs`): program icons, live agent titles, status marks, overflow chips, panel toggles.
  The first tab sits flush with the sheet, so its corner is the sheet's corner.
  Closing a tab with unsaved edits or a running program asks first.
- **Side panels**, stackable and reorderable by dragging their grip:
  - **Files**, with four modes in its header:
    - Files: an explorer coloured the way VS Code colours Git state (modified, untracked, staged, conflicted,
      gitignored), with new, rename (Enter or F2), duplicate, delete, move by dragging (with Undo), keyboard
      navigation and a right-click menu.
    - Changes: a commit box, Conflicts/Staged/Unstaged groups, per-file and per-hunk staging, stashes,
      merge and rebase continue/abort, the branch with pull/push/publish, and a graph of the current branch
      or all branches.
    - Search: ripgrep across the project.
    - PRs: the repo's open pull requests (`gh`), yours first, with review state and checks; check one out
      or copy its link.
  - ⌘P opens Quick Open, ⌘⇧F Search, ⌃⇧G Changes, ⌘⇧E the explorer.
  - Accounts: Claude Code, Codex and Antigravity usage from `ccswap list --json`
  - Nutrition: today's calories and macros from my
    [meal tracker bot](https://github.com/hexxt-git/meal-tracking-bot)'s read-only API
- **File tabs** (`viewer`, `video-bar`): code editor, Markdown block editor, images, PDF, CSV/TSV and xlsx
  tables, JSON/YAML/plist trees, SQLite, archives, fonts, hex, diffs, Office documents, audio, and video
  drawn in a terminal with a floating control bar.
  - Git in the code editor: a strip beside the text marks changed lines; the status bar shows who last
    changed the cursor's line and steps through the file's changes; the tab switches between Edit, Diff,
    Blame, History and Merge (for conflicts). ⌃G goes to a line. Word wrap is on by default.
  - Diff and commit tabs show changes side by side or unified, with syntax highlighting.
  - Image diffs (PNG, JPEG, SVG and anything else macOS reads) show both versions side by side, a swipe
    slider, a fade, or a heat map with how much changed. An SVG can also show its source diff.
  - Files opened from a terminal land here too, so agents need no telling: `open file` (from you or an
    agent) and Cmd-click on a path (`file.ts:42` goes to the line) open a tab in the shown space. Web
    pages, folders, URLs and any `open` flag (`-a`, `-R`) still go to macOS.
- **Go to** (⌘O, `my-picker`): every space and tab, named after what its agent is doing.
- **Command palette** (⌘⇧P, `my-palette`) with this layout's shortcuts.
- **Look**: themes `hexxt-theme` and `hexxt-ayu`, and the same near-black card for every menu and dialog:
  menus (`my-menu`, `my-new-menu`), toasts (`my-toast`), confirm (`my-confirm`), rename (`my-prompt`),
  new worktree (`my-worktree`), add machine (`my-machine-add`) and Settings (`my-settings`), with a deeper
  backdrop behind dialogs (`my-scrim`). Motion is subtle and native: menus drop from the button that
  opened them, dialogs rise in, and the sidebar and panels fade their contents in.

Also here:

- [`vscode/graphite-deep-themes/`](vscode/graphite-deep-themes): matching VS Code themes (`hexxt-theme`,
  `Graphite Deep`).
- [`demo/`](demo): the throwaway demo behind the screenshots.

## Install

1. Copy `herdr-code/layouts`, `herdr-code/mods` and `herdr-code/themes` into `~/.config/herdr-app/`.
2. Merge `herdr-code/keys.json` and `herdr-code/programs.json` into the files of the same name there.
3. Run `herdr-app check ~/.config/herdr-app/mods/<name>` for each mod, then
   `herdr-app do layout.switch '{"name":"herdr-code"}'`. `ctrl-shift-l` switches back.
4. For `open` in Herdr terminals, add this to `~/.zshrc` (needs Node 22+). Outside Herdr nothing changes:

   ```sh
   [ -n "$HC_TERMINAL_SOCKET" ] && export PATH="$HOME/.config/herdr-app/mods/files-grip/bin:$PATH"
   ```

Optional:

- `brew install ffmpeg poppler gh` for video, audio, PDFs and the PRs mode. For PRs, also run
  `gh auth login` once.
- The Xcode command line tools (`xcode-select --install`): font previews and image diffs compile a small
  Swift helper on first use.

The side panels that read your own data say "Not set up" until you do this:

- **Accounts** runs `~/.local/bin/ccswap list --json`. Install ccswap there, or hide the panel with its
  toggle in the tab row.
- **Nutrition** reads `~/.config/meal-tracker/api.json`:

  ```json
  { "url": "https://…/telegram-webhook/api", "key": "mt_…" }
  ```

  Both come from the meal tracker bot's Settings → API access. Until the file exists the panel shows how
  to set it up, with a Check again button.

- VS Code: copy `vscode/graphite-deep-themes/` to `~/.vscode/extensions/local.graphite-deep-0.0.1/`.

Built for macOS. `gpui-kit.d.ts` is left out of the mods; Herdr writes it to `~/.config/herdr-app/`.

## Tests and checks

```sh
npm install      # ESLint, once
npm test         # every *.test.mjs under herdr-code/mods
npm run lint     # undefined names and unused imports
npm run check    # herdr-app check on every mod (needs Herdr installed)
```

Tests run the mods' own files under Node: `tools/register.mjs` stands in for Herdr's modules (`herdr`,
`gpui-kit`, `gpui-base`), so a test can draw a view and read back what it shows. The stand-in also fails a
style call without a value (`flex_shrink()`), which Herdr only rejects when it draws.

## Screenshots

Every screenshot comes from `demo/`: a second Herdr window with its own home folder and its own core
session, made-up projects, fake agents, and stand-ins for ccswap and the meal API. Your own window and
data are never involved.

```sh
sh demo/start.sh     # opens the demo window (home: ~/.herdr-demo)
sh demo/stage.sh     # spaces, agents, dev servers, a README tab
sh demo/shoot-all.sh # every screenshot here, plus herdr-code/preview.png
node demo/shoot-sky.mjs <out> [sky.js]  # the sidebar sky in every state (SKY_ONLY=0,3 for some)
sh demo/stop.sh      # or demo/reset.sh to delete the demo home too
```

## Credits

File icons in `files-grip` come from [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme)
(MIT) via [cybertron288/herdr-mods](https://github.com/cybertron288/herdr-mods).

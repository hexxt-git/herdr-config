# herdr-config

My setup for [Herdr](https://herdr.dev), the desktop app for terminals and coding agents: a dark,
borderless layout where every project shows its logo, agents and dev servers live in the sidebar, and
files open as editable tabs.

![Overview: spaces with project logos, agents by status, dev servers, side panels, a "needs you" banner](screenshots/overview.png)

| | |
| --- | --- |
| ![A Markdown file open in the block editor](screenshots/markdown.png) | ![An agent waiting for permission](screenshots/needs-you.png) |
| Files open as tabs: code editor, Notion-style Markdown, images, PDF, CSV, SQLite, archives, fonts, video | An agent that needs you is flagged in the sidebar, on its space and tab, and with a banner |

![The custom Settings screen](screenshots/settings.png)

## What's in it

The layout is `herdr-logos` (a clone of Herdr's main layout), in [`herdr-logos/`](herdr-logos). Its
[`RECIPE.md`](herdr-logos/RECIPE.md) describes every part in detail.

- **Sidebar** (`logo-side`)
  - Project logos: found automatically (favicon, icon, logo) or set per folder in `space-logos.json`.
  - Spaces grouped by folder, worktrees nested under their checkout, git branch and ahead/behind.
  - Agents grouped by status, with their helpers.
  - **Servers**: dev servers and Docker containers your terminals started, named by tool, with their ports.
- **Tab row** (`logo-tabs`): program icons, live agent titles, status marks, overflow chips, panel toggles.
  Closing a tab with unsaved edits or a running program asks first.
- **Side panels**, stackable and reorderable by dragging their grip:
  - **Files**, with three modes in its header:
    - Files: an explorer coloured the way VS Code colours Git state (modified, untracked, staged, conflicted,
      gitignored), with new, rename, duplicate, delete, move by dragging and a right-click menu.
    - Changes: Source Control with a commit box, staged/unstaged/merge groups, per-file and per-hunk staging,
      stashes, and the branch with pull/push/publish.
    - Search: ripgrep across the project.
  - ⌘P opens Quick Open, ⌘⇧F Search, ⌃⇧G Changes, ⌘⇧E the explorer.
  - Open PRs (`gh`)
  - Accounts: Claude Code, Codex and Antigravity usage from `ccswap list --json`
  - Nutrition: today's calories and macros from my
    [meal tracker bot](https://github.com/hexxt-git/meal-tracking-bot)'s read-only API
- **File tabs** (`viewer`, `video-bar`): code editor, Markdown block editor, images, PDF, CSV/TSV and xlsx
  tables, JSON/YAML/plist trees, SQLite, archives, fonts, hex, diffs, Office documents, audio, and video
  drawn in a terminal with a floating control bar.
  - Git in the code editor: the status bar shows who last changed the cursor's line and steps through the
    file's changes; the tab switches between Edit, Diff, Blame, History and Merge (for conflicts). ⌃G goes to
    a line. Diff and commit tabs show changes side by side or unified.
- **Look**: themes `hexxt-theme` and `hexxt-ayu`, frameless dark menus (`my-menu`, `my-new-menu`), toasts
  (`my-toast`), confirm card (`my-confirm`) and Settings (`my-settings`), with a deeper backdrop
  behind dialogs (`my-scrim`).

Also here:

- [`vscode/graphite-deep-themes/`](vscode/graphite-deep-themes): matching VS Code themes (`hexxt-theme`,
  `Graphite Deep`).
- [`claude-skills/herdr-maintain/`](claude-skills/herdr-maintain): a Claude Code skill for setting and
  debugging the project logos.
- [`demo/`](demo): the throwaway demo behind the screenshots.

## Install

1. Copy `herdr-logos/layouts`, `herdr-logos/mods` and `herdr-logos/themes` into `~/.config/herdr-app/`.
2. Merge `herdr-logos/keys.json` and `herdr-logos/programs.json` into the files of the same name there.
3. Run `herdr-app check ~/.config/herdr-app/mods/<name>` for each mod, then
   `herdr-app do layout.switch '{"name":"herdr-logos"}'`. `ctrl-shift-l` switches back.

Optional:

- `brew install ffmpeg poppler gh` for video, audio, PDFs and the PRs panel.
- The Accounts panel needs `~/.local/bin/ccswap`.
- The Nutrition panel needs `~/.config/meal-tracker/api.json` with `{ "url": "…/api", "key": "…" }`.
  Get both from the bot's Settings → API access.
- Claude skill: copy `claude-skills/herdr-maintain/` to `~/.claude/skills/herdr-maintain/`.
- VS Code: copy `vscode/graphite-deep-themes/` to `~/.vscode/extensions/local.graphite-deep-0.0.1/`.

Built for macOS. `gpui-kit.d.ts` is left out of the mods; Herdr writes it to `~/.config/herdr-app/`.

## Screenshots

Every screenshot comes from `demo/`: a second Herdr window with its own home folder and its own core
session, made-up projects, fake agents, and stand-ins for ccswap and the meal API. Your own window and
data are never involved.

```sh
sh demo/start.sh     # opens the demo window (home: ~/.herdr-demo)
sh demo/stage.sh     # spaces, agents, dev servers, a README tab
sh demo/shoot-all.sh # every screenshot here, plus herdr-logos/preview.png
sh demo/stop.sh      # or demo/reset.sh to delete the demo home too
```

## Credits

File icons in `files-grip` come from [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme)
(MIT) via [cybertron288/herdr-mods](https://github.com/cybertron288/herdr-mods).

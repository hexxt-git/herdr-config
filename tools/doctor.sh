#!/bin/sh
# Checks the programs the herdr-code mods call, and prints how to install what's missing on this system
# (macOS with Homebrew, Debian/Ubuntu, Fedora, Arch; WSL counts as its Linux). Changes nothing.
# Usage: sh tools/doctor.sh

os=$(uname)
if [ "$os" = Darwin ]; then pm=brew
elif command -v apt-get >/dev/null; then pm=apt
elif command -v dnf >/dev/null; then pm=dnf
elif command -v pacman >/dev/null; then pm=pacman
else pm=unknown; fi

missing=""
# check <command> <what it's for> <brew> <apt> <dnf> <pacman> [required]
check() {
  if command -v "$1" >/dev/null 2>&1; then printf '  ok       %-10s %s\n' "$1" "$2"; return; fi
  case $pm in brew) p=$3 ;; apt) p=$4 ;; dnf) p=$5 ;; pacman) p=$6 ;; *) p=$1 ;; esac
  [ "$p" = "-" ] && { printf '  n/a      %-10s %s (macOS only)\n' "$1" "$2"; return; }
  printf '  %-8s %-10s %s\n' "${7:-missing}" "$1" "$2"
  case " $missing " in *" $p "*) ;; *) missing="$missing $p" ;; esac
}
# any <what it's for> <command...>: one of several commands is enough (clipboard, trash).
any() {
  what=$1; shift
  for c in "$@"; do command -v "$c" >/dev/null 2>&1 && { printf '  ok       %-10s %s\n' "$c" "$what"; return 0; }; done
  return 1
}

echo "Herdr Code: programs the mods use ($os, $pm)"
echo
echo "Needed:"
check git "Files, Changes, branches, blame, the sidebar's git state" git git git git required
check rg "Search and quick open" ripgrep ripgrep ripgrep ripgrep required
check lsof "Servers under the agents list" - lsof lsof lsof required
check ps "Servers (the process tree)" - procps procps-ng procps-ng required
echo
echo "Viewers (each only for its kind of file):"
check ffmpeg "video, audio, images GPUI can't decode, logo thumbnails off macOS" ffmpeg ffmpeg ffmpeg-free ffmpeg
check ffprobe "media info, image sizes off macOS" ffmpeg ffmpeg ffmpeg-free ffmpeg
check pdftoppm "PDF pages" poppler poppler-utils poppler-utils poppler
check pdftotext "PDF search and copy" poppler poppler-utils poppler-utils poppler
check sqlite3 "SQLite databases" sqlite sqlite3 sqlite sqlite
check bsdtar "archives (zip, tar, 7z, ...)" libarchive libarchive-tools bsdtar libarchive
check unzip "Office spreadsheets and decks" unzip unzip unzip unzip
check xxd "hex view, colour picker" vim xxd vim-common xxd
check file "hex view's file type" - file file file
check ruby "YAML as a tree" ruby ruby ruby ruby
check python3 "plists as a tree off macOS" python python3 python3 python
if [ "$os" != Darwin ]; then check pandoc "Word, RTF and ODT documents off macOS" pandoc pandoc pandoc pandoc; fi
check gh "the PRs tab" gh gh gh github-cli
echo
echo "Desktop:"
if [ "$os" = Darwin ]; then
  check swiftc "image diffs and font sheets (Xcode command line tools: xcode-select --install)" - - - -
  any "trash (Delete moves files to the Trash)" trash || printf '  missing  %-10s %s\n' trash "trash (macOS 14+ has /usr/bin/trash)"
else
  echo "  n/a      swiftc     image diffs and font sheets need macOS (CoreGraphics, CoreText)"
  if ! any "clipboard" wl-copy xclip xsel clip.exe; then
    printf '  missing  %-10s %s\n' clipboard "copying paths, rows, text and colours"
    case $pm in apt|dnf|pacman) missing="$missing wl-clipboard xclip" ;; esac
  fi
  if ! any "trash (Delete moves files to the Trash)" gio trash-put trash; then
    printf '  missing  %-10s %s\n' trash "Delete and Discard for untracked files"
    case $pm in apt|dnf|pacman) missing="$missing trash-cli" ;; esac
  fi
  any "opening files and links" xdg-open explorer.exe >/dev/null || printf '  missing  %-10s %s\n' xdg-open "opening files and links"
fi

echo
if [ -z "$missing" ]; then echo "Everything is here."; exit 0; fi
case $pm in
  brew) echo "Install:  brew install$missing" ;;
  apt) echo "Install:  sudo apt install$missing" ;;
  dnf) echo "Install:  sudo dnf install$missing" ;;
  pacman) echo "Install:  sudo pacman -S$missing" ;;
  *) echo "Install these with your package manager:$missing" ;;
esac

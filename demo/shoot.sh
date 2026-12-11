#!/bin/sh
# Saves the demo window as screenshots/<name>.png after an optional wait in seconds (default 0).
here=$(cd "$(dirname "$0")" && pwd)
demo="${HERDR_DEMO_HOME:-$HOME/.herdr-demo}"
sleep "${2:-0}"
HERDR_APP_HOME="$demo/.config/herdr-app" herdr-app shot "$(dirname "$here")/screenshots/$1.png"

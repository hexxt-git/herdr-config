#!/bin/sh
# Saves the demo window as screenshots/<name>.png after an optional wait in seconds (default 0).
here=$(cd "$(dirname "$0")" && pwd)
demo="${HERDR_DEMO_HOME:-$HOME/.herdr-demo}"
# A covered window loads no pictures: bring the demo to the front first.
osascript -e "tell application \"System Events\" to set frontmost of (first process whose unix id is $(cat "$demo/herdr.pid")) to true" > /dev/null 2>&1
sleep "${2:-0}"
HERDR_APP_HOME="$demo/.config/herdr-app" herdr-app shot "$(dirname "$here")/screenshots/$1.png"

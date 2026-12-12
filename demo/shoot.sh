#!/bin/sh
# Saves the demo window as screenshots/<name>.png after an optional wait in seconds (default 0).
# macOS captures the window itself, so the shot has its traffic lights and rounded corners; frame.swift
# adds the light border.
here=$(cd "$(dirname "$0")" && pwd)
demo="${HERDR_DEMO_HOME:-$HOME/.herdr-demo}"
pid=$(cat "$demo/herdr.pid")
front() { osascript -e "tell application \"System Events\" to set frontmost of (first process whose unix id is $pid) to true" > /dev/null 2>&1; }
# A covered window loads no pictures, and only the front window's traffic lights have colour:
# bring the demo forward before the wait and again just before the shot.
front
sleep "${2:-0}"
out="$(dirname "$here")/screenshots/$1.png"
# Another app can take the focus back at any moment: retake until the lights have colour.
for _ in 1 2 3 4 5 6 7 8 9 10; do
  front
  sleep 1
  screencapture -x -o -l "$(swift "$here/window-id.swift" "$pid")" "$out"
  swift "$here/lights.swift" "$out" && break
done
swift "$here/frame.swift" "$out"
echo "$out"

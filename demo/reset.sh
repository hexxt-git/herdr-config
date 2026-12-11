#!/bin/sh
# Stops the demo and deletes its home folder, so the next start.sh builds everything fresh.
here=$(cd "$(dirname "$0")" && pwd)
demo="${HERDR_DEMO_HOME:-$HOME/.herdr-demo}"
sh "$here/stop.sh"
case "$demo" in
  */.herdr-demo|*herdr-demo*) rm -rf "$demo" ;;
  *) echo "Not deleting $demo: its name doesn't contain herdr-demo" >&2; exit 1 ;;
esac

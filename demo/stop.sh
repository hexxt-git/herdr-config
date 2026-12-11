#!/bin/sh
# Closes the demo window, its herdr-core session and the made-up meal API. The demo home stays.
here=$(cd "$(dirname "$0")" && pwd)
demo="${HERDR_DEMO_HOME:-$HOME/.herdr-demo}"
[ -f "$demo/herdr.pid" ] && kill "$(cat "$demo/herdr.pid")" 2>/dev/null
HOME="$demo" HC_SESSION=herdr-demo hc server stop
pkill -f "$here/fake/meal_api.py"
exit 0

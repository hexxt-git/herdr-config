#!/bin/sh
# Fills the demo window (started by demo/start.sh) with spaces, agents and dev servers.
set -e
here=$(cd "$(dirname "$0")" && pwd)
demo="${HERDR_DEMO_HOME:-$HOME/.herdr-demo}"
code="$demo/Documents/code"
agent="$here/fake/bin/demo-agent"
export HERDR_APP_HOME="$demo/.config/herdr-app"

for _ in $(seq 1 60); do herdr-app status > /dev/null 2>&1 && break; sleep 0.5; done

do_() { herdr-app do "$1" "$2"; }
id() { sed -n 's/.*"'"$1"'": *"\([^"]*\)".*/\1/p'; }

do_ space.new "{\"folder\":\"$demo\"}" > /dev/null

notes=$(do_ space.new "{\"folder\":\"$code/personal/notes\",\"argv\":[\"$agent\",\"notes\",\"idle\"]}" | id space)
ray=$(do_ space.new "{\"folder\":\"$code/personal/glint\",\"argv\":[\"$agent\",\"bvh\",\"done\"]}" | id space)

do_ space.new "{\"folder\":\"$code/work/orvane-web-checkout\"}" > /dev/null
web=$(do_ space.new "{\"folder\":\"$code/work/orvane-web\",\"argv\":[\"$agent\",\"checkout\",\"blocked\"]}" | id space)
do_ tab.new "{\"space\":\"$web\",\"name\":\"dev\",\"argv\":[\"python3\",\"-m\",\"http.server\",\"5173\",\"--directory\",\"public\"],\"focus\":false}" > /dev/null

api=$(do_ space.new "{\"folder\":\"$code/work/orvane-api\",\"argv\":[\"$agent\",\"refunds\",\"working\"]}" | id space)
do_ tab.new "{\"space\":\"$api\",\"name\":\"dev\",\"argv\":[\"node\",\"src/server.js\"],\"focus\":false}" > /dev/null
readme=$(do_ tab.new "{\"space\":\"$api\",\"mod\":\"viewer\",\"name\":\"README.md\",\"props\":{\"path\":\"$code/work/orvane-api/README.md\",\"on\":null,\"root\":\"$code/work/orvane-api\"},\"focus\":false}" | id pane)
do_ pane.rename "{\"pane\":\"$readme\",\"name\":\"README.md\"}" > /dev/null
do_ space.select "{\"id\":\"$api\"}" > /dev/null
echo "Staged: $api"

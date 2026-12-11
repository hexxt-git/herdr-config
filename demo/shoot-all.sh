#!/bin/sh
# Takes every screenshot of the README and the gallery preview, from a staged demo (start.sh, stage.sh).
set -e
here=$(cd "$(dirname "$0")" && pwd)
repo=$(dirname "$here")
demo="${HERDR_DEMO_HOME:-$HOME/.herdr-demo}"
export HERDR_APP_HOME="$demo/.config/herdr-app"

# The id of the tab named $2 in the space named $1.
tab() {
  herdr-app ls | python3 -c 'import json, sys
for s in json.load(sys.stdin)["spaces"]:
    for t in s["tabs"]:
        if s["name"] == sys.argv[1] and t["name"] == sys.argv[2]: print(t["id"])' "$1" "$2"
}
show() { herdr-app do tab.select "{\"id\":\"$(tab "$1" "$2")\"}" > /dev/null; }

# The banner about the blocked agent is still up: the overview shows it.
show orvane-api 1
sh "$here/shoot.sh" overview 6

show orvane-api README.md
sh "$here/shoot.sh" markdown 3

# Looking at the blocked agent also dismisses the banner.
show orvane-web 1
sh "$here/shoot.sh" needs-you 3

show orvane-api 1
sh "$here/shoot.sh" preview 3
mv "$repo/screenshots/preview.png" "$repo/herdr-logos/preview.png"
sips -Z 640 "$repo/herdr-logos/preview.png" --out "$repo/herdr-logos/layouts/herdr-logos.png" > /dev/null

herdr-app do mod.open '{"name":"my-settings"}' > /dev/null
sh "$here/shoot.sh" settings 2
herdr-app do overlay.close > /dev/null

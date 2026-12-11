# Demo

A throwaway Herdr window for screenshots. It runs beside your own with its own home folder
(`~/.herdr-demo`, or `$HERDR_DEMO_HOME`) and its own herdr-core session (`HC_SESSION=herdr-demo`), so
none of your spaces, terminals, accounts or files show up.

- `start.sh`: installs `../herdr-logos` into the demo home, makes the projects in `projects/` into git
  repos (`seed.sh`), starts a fake meal API (`fake/meal_api.py`, port 47613), and opens the window.
- `stage.sh`: spaces for each project, agents in four states (`fake/bin/demo-agent` prints a made-up
  session and reports its status), two dev servers, and a README tab.
- `shoot.sh <name> [seconds]`: saves the window to `../screenshots/<name>.png`.
- `shoot-all.sh`: every screenshot in the README plus the gallery's `preview.png`, in order.
- `stop.sh` closes it; `reset.sh` also deletes the demo home.

Accounts come from `fake/ccswap`; every email is `@example.com`. Keep the demo home's path short:
Herdr's sockets live inside it.

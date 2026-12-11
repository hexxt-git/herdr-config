#!/bin/sh
# Copies demo/projects into the demo home as git repos, with a little history, a worktree and some
# uncommitted changes for the Files and Changes panels. Does nothing once they exist.
set -e
here=$(cd "$(dirname "$0")" && pwd)
code="$1/Documents/code"
[ -d "$code" ] && exit 0
mkdir -p "$code"
cp -R "$here/projects/" "$code/"

g() { dir=$1; shift; git -C "$dir" -c user.name=Alex -c user.email=alex@example.com -c init.defaultBranch=main -c commit.gpgsign=false "$@"; }

for repo in work/orvane-api work/orvane-web personal/glint personal/notes; do
  g "$code/$repo" init -q
  g "$code/$repo" add -A
  g "$code/$repo" commit -q -m "Initial commit"
done

# orvane-api: some history for the graph (a merged fix branch), then a refunds branch with work in progress.
api="$code/work/orvane-api"
g "$api" commit -q --allow-empty -m "Customers endpoint with order history"
g "$api" checkout -q -b fix/currency
g "$api" commit -q --allow-empty -m "Format amounts in the shop's currency"
g "$api" commit -q --allow-empty -m "Round parsed amounts to whole cents"
g "$api" checkout -q main
g "$api" commit -q --allow-empty -m "Health check skips the API key"
g "$api" merge -q --no-ff -m "Merge fix/currency" fix/currency
g "$api" commit -q --allow-empty -m "CI on Node 22"
g "$api" checkout -q -b feature/refunds
g "$api" commit -q --allow-empty -m "Refund docs"
# fake/wip holds the files as they are mid-change: edited ones, a new test, the redrawn icon (for the image
# diff). The money fix is staged; the legacy webhooks are deleted; .env is a gitignored file.
cp -R "$here/fake/wip/orvane-api/" "$api/"
g "$api" add src/lib/money.js
g "$api" rm -q src/legacy/webhooks.js
g "$api" reset -q -- src/legacy/webhooks.js
sed -i '' 's/- \[ \] Partial refunds/- [x] Partial refunds/' "$api/README.md"
printf 'PORT=3000\nORVANE_API_KEY=dev-key\n' > "$api/.env"

# orvane-web: a worktree for the checkout redesign, nested under its checkout in the sidebar.
web="$code/work/orvane-web"
g "$web" worktree add -q -b checkout-redesign "$code/work/orvane-web-checkout"
printf '\n// Savings and delivery date: in progress.\n' >> "$code/work/orvane-web-checkout/src/components/CheckoutSummary.tsx"

# notes: an edited file.
printf '\n## Ideas\n\n- A dashboard for refund reasons\n' >> "$code/personal/notes/weekly.md"

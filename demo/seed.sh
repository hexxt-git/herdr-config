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

# orvane-api: a refunds branch with work in progress.
api="$code/work/orvane-api"
g "$api" checkout -q -b feature/refunds
printf '\nexport async function refund(order, amount) {\n  if (!(amount > 0) || amount > order.captured - order.refunded) throw new RangeError("amount out of range");\n  order.refunded += amount;\n  order.status = order.refunded === order.captured ? "refunded" : "partially_refunded";\n  return order;\n}\n' >> "$api/src/routes/orders.js"
mkdir -p "$api/test"
printf 'import { test } from "node:test";\nimport assert from "node:assert";\nimport { refund } from "../src/routes/orders.js";\n\ntest("partial refund", () => {\n  const order = { captured: 1000, refunded: 0 };\n  assert.equal(refund(order, 400).status, "partially_refunded");\n});\n' > "$api/test/refunds.test.js"
# A redrawn icon, for the image diff.
cp "$here/fake/favicon-new.svg" "$api/public/favicon.svg"

# orvane-web: a worktree for the checkout redesign, nested under its checkout in the sidebar.
web="$code/work/orvane-web"
g "$web" worktree add -q -b checkout-redesign "$code/work/orvane-web-checkout"
printf '\n// Savings and delivery date: in progress.\n' >> "$code/work/orvane-web-checkout/src/components/CheckoutSummary.tsx"

# notes: an edited file.
printf '\n## Ideas\n\n- A dashboard for refund reasons\n' >> "$code/personal/notes/weekly.md"

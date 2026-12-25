#!/bin/bash
# FB11930 runner. Usage: bash scripts/fb11930/run.sh <tree with node_modules>. No server, no network, made-up data.
set -e
TREE=$(cd "${1:-.}" && pwd)
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$(mktemp -d)
printf "export * from '%s/services/textGuard';\nexport { STATUS_CONFIG } from '%s/constants';\n" "$TREE" "$TREE" > "$OUT/entry.ts"
"$TREE/node_modules/.bin/esbuild" "$OUT/entry.ts" --bundle --format=esm --platform=node --outfile="$OUT/guard.mjs" --log-level=warning
node "$HERE/check.mjs" "$OUT/guard.mjs"

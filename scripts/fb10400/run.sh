#!/bin/sh
# FB10400: bash scripts/fb10400/run.sh <tree with node_modules> [port]
exec node "$(dirname "$0")/test.mjs" "${1:-.}" "${2:-5498}"

#!/bin/sh
# FB10401: bash scripts/fb10401/run.sh <tree with node_modules> [port]
exec node "$(dirname "$0")/test.mjs" "${1:-.}" "${2:-5498}"

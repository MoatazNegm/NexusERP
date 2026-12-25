#!/bin/sh
# FB10380: bash scripts/fb10380/run.sh <tree with node_modules>
exec node "$(dirname "$0")/test.mjs" "${1:-.}" "${2:-5496}"

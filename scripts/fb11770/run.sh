#!/bin/sh
# FB11770: bash scripts/fb11770/run.sh <tree with node_modules>
exec node "$(dirname "$0")/test.mjs" "${1:-.}" "${2:-5497}"

#!/bin/sh
# FB10400: PW_DIR=<folder with node_modules/playwright> bash scripts/fb10400/run.sh <built tree> [port]. Run it with no network.
exec node "$(dirname "$0")/test.mjs" "${1:-.}" "${2:-5497}"

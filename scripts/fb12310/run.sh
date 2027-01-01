#!/bin/bash
# bash run.sh <tree with node_modules> [section letter] : FB12310-FB12320, private no-network server, secret folders hidden, empty environment, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
exec env -i PATH="$PATH" HOME="${TMPDIR:-/tmp}" TMPDIR="${TMPDIR:-/tmp}" TURSO_ENABLED=0 timeout 900 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; exec node "$0" "$1" "$2"' "$H/live.mjs" "$src" "$2"

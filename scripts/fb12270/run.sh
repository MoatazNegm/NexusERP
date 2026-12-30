#!/bin/bash
# bash run.sh <tree with node_modules> [section letter] : FB12270-FB12275, private no-network server, secret folders hidden, empty environment, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
exec env -i PATH="$PATH" HOME="${TMPDIR:-/tmp}" TMPDIR="${TMPDIR:-/tmp}" timeout 600 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; exec node "$0" "$1" 5498 "$2"' "$H/live.mjs" "$src" "$2"

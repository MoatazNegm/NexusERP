#!/bin/bash
# bash run.sh <tree with node_modules> [section letters, e.g. AC] : FB12110-FB12116, private no-network server, secret folders hidden, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
exec timeout 900 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; exec node "$0" "$@"' "$H/live.mjs" "$src" "$2"

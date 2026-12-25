#!/bin/bash
# bash run.sh <tree with node_modules> : FB11900-FB11905, private no-network server, secret folders hidden, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
exec timeout 600 unshare -m -n bash -c 'for d in /root/.erp-keys /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; exec node "$@"' _ "$H/live.mjs" "$src" "${@:2}"

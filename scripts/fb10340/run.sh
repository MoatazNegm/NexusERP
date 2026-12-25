#!/bin/bash
# bash run.sh <tree with node_modules> : FB10340-FB10344, private no-network server, secret folders hidden, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
exec timeout 300 unshare -m -n bash -c 'for d in /home/erp/secrets /root/.erp-keys /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; exec node "$0" "$1"' "$H/live.mjs" "$src"

#!/bin/bash
# bash run.sh <tree with node_modules> [section, as "A:", "B:", "C:"] : FB12680-FB12682, private no-network server, secret folders hidden, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
exec timeout 2400 unshare -m -n bash -c 'for d in /root/.erp-keys /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; exec node "$0" "$1" 5480 "$2"' "$H/live.mjs" "$src" "$2"

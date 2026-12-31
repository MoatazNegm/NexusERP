#!/bin/bash
# bash run.sh <tree with node_modules> [filter, e.g. "G:"]: FB12480-FB12487, private no-network server, secret folders hidden, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
exec timeout 2400 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; exec node "$0" "$1" 5480 "" "$2"' "$H/live.mjs" "$src" "$2"

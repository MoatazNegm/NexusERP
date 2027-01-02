#!/bin/bash
# bash run.sh <tree with node_modules> : FB13600-FB13609, private no-network server, secret folders hidden, made-up data
H=$(cd "$(dirname "$0")" && pwd); T=$(cd "$1" && pwd)
exec timeout 500 unshare -m -n --propagation private bash -c 'for d in /home/erp/secrets /root/.erp-keys /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; rc=0; node "$0/live.mjs" "$1" 5490 || rc=1; for s in 1 2; do node "$0/walk.mjs" "$1" 5491 $s 300 || rc=1; node "$0/walk.mjs" "$1" 5491 $s 300 twins || rc=1; done; exit $rc' "$H" "$T"

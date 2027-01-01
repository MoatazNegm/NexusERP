#!/bin/bash
# bash run.sh <tree with node_modules> [section, as "A:" ... "E:"] : FB13140-FB13144, private no-network server, secret folders hidden, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
exec timeout 900 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; exec node "$0" "$1" 5497 "$2"' "$H/check.mjs" "$src" "$2"

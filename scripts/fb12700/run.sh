#!/bin/bash
# bash run.sh <tree with node_modules> [section letter] : FB12700-FB12706, private no-network servers, secret folders hidden, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
# section F needs a Node with node:sqlite (22.5 or newer); the newest one of nvm is taken when the default is older
N=node; $N -e "require('node:sqlite')" 2>/dev/null || N=$(ls -d /root/.nvm/versions/node/v2[2-9]*/bin/node 2>/dev/null | tail -1); export N=${N:?no Node 22.5 or newer}
exec timeout 230 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up
h=$(mktemp); printf "127.0.0.1 localhost\n" > $h; mount --bind $h /etc/hosts; rm -f $h; exec "$N" "$0" "$1" "$2"' "$H/live.mjs" "$src" "$2"

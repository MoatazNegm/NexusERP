#!/bin/bash
# bash run.sh <tree with node_modules> [section letter] : FB12460-FB12465, private no-network server and mail server, secret folders hidden, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
exec timeout 400 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up
h=$(mktemp); printf "127.0.0.1 localhost mail.quickstor.net other.example.invalid\n" > $h; mount --bind $h /etc/hosts; rm -f $h; exec node "$0" "$1" "$2"' "$H/live.mjs" "$src" "$2"

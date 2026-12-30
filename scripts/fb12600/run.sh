#!/bin/bash
# PW_DIR=<folder with node_modules/playwright> CHROME=<chrome> bash run.sh <BUILT tree with node_modules> [section A-F] : FB12600-FB12605
# The temp folder is mounted at /mnt: the browser needs a short path. Private no-network server and browser, secret folders hidden, made-up data.
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
exec timeout 1800 unshare -m -n bash -c 'for d in /root/.erp-keys /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; mount --bind "${TMPDIR:-/tmp}" /mnt; export TMPDIR=/mnt HOME=/mnt; exec node "$0" "$1" 5493 "$2"' "$H/ui.mjs" "$src" "$2"

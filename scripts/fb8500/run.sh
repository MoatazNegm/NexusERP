#!/bin/bash
# bash run.sh <tree>  : private no-network server, secret folders hidden, made-up data (harness: ../fb7800/h.py)
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
W=$(mktemp -d "${TMPDIR:-/tmp}/fb8500-XXXXXX")
exec timeout 120 unshare -m -n bash -c 'for d in /home/erp/secrets /root/.erp-keys /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; export PYTHONPATH="$0/../fb7800"; python3 -B "$0/check.py" "$1" "$2"' "$H" "$W" "$src"

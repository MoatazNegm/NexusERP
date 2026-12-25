#!/bin/bash
# bash run.sh <tree> [out dir]  : private no-network server, secret folders hidden, made-up data (uses ../fb7800/h.py)
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd); W=$(mktemp -d "${TMPDIR:-/tmp}/fb9000-XXXXXX")
timeout 90 unshare -m -n bash -c 'for d in /home/erp/secrets /root/.erp-keys /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; cd "$0"; python3 -B check.py "$1" "$2"' "$H" "$W" "$src" </dev/null; rc=$?
[ -n "$2" ] && mkdir -p "$2" && command cp -f "$W"/log.txt "$W"/server.log "$2"/
exit $rc

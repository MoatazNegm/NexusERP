#!/bin/bash
# bash run.sh <tree with node_modules> [section letter] : FB12350-FB12354, private no-network server, secret folders hidden, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd); W=$(mktemp -d "${TMPDIR:-/tmp}/fb12350-XXXXXX")
env -i PATH="$PATH" HOME="$W" TMPDIR="$W" timeout 300 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; cd "$1"; exec python3 -B "$0" "$1" "$2" "$3"' "$H/live.py" "$W" "$src" "$2" </dev/null
rc=$?; [ -n "$KEEP" ] && cp "$W/server.log" "$KEEP"; rm -rf "$W"; exit $rc

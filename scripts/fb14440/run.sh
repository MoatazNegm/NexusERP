#!/bin/bash
# bash run.sh <tree with node_modules> : FB14440, full restore brings back every file or changes nothing. One private server,
# no network but loopback, secret folders hidden, made-up data, a small disk of its own for the disk-full step.
H=$(cd "$(dirname "$0")" && pwd); T=$(cd "$1" && pwd) || exit 2; N=$(command -v node); W=$(mktemp -d "${TMPDIR:-/tmp}/fb14440r-XXXX"); export H T N W
timeout 600 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp/secrets /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up
mkdir $W/small && mount -t tmpfs -o size=12m none $W/small; TMPDIR=$W SMALL=$W/small exec "$N" "$H/restore.mjs" "$T"' </dev/null > "$W/out" 2>&1; rc=$?
grep -v '^ok' "$W/out" | cut -c1-400; rm -rf "$W"; exit $rc

#!/bin/bash
# bash run.sh <tree with node_modules> [erp|qrp] : FB13040-FB13045, private servers on one made-up cloud store (needs scripts/fb12820 beside it).
# No network but loopback, secret folders hidden, made-up data. Prints the failing steps and "N of M steps passed".
H=$(cd "$(dirname "$0")" && pwd); T=$(cd "$1" && pwd) || exit 2; K=${2:-erp}; export H T K; N=$(command -v node); export N; W=$(mktemp -d "${TMPDIR:-/tmp}/fb13040r-XXXX"); export W
timeout 600 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp/secrets /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; TMPDIR=$W exec "$N" "$H/copies.mjs" $K "$T"' </dev/null 2>&1 | grep -v '^ok' | cut -c1-300; rc=${PIPESTATUS[0]}
rm -rf "$W"; exit $rc

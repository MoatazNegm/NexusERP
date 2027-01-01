#!/bin/bash
# bash run.sh <tree with node_modules> [section A|B|C|D] [erp|qrp] : FB12820-FB12827, two or three private servers on one made-up cloud store.
# No network but loopback, secret folders hidden, made-up data. Prints the failing steps and "N of M steps passed" in all.
H=$(cd "$(dirname "$0")" && pwd); T=$(cd "$1" && pwd) || exit 2; K=${3:-erp}; export H T K; N=$(command -v node); export N; W=$(mktemp -d "${TMPDIR:-/tmp}/fb12820r-XXXX"); export W; rc=0
for s in $(echo "${2:-A B C D}" | tr A-D a-d); do S=$s; export S
timeout 600 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp/secrets /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; TMPDIR=$W exec "$N" "$H/$S.mjs" $K "$T"' </dev/null > "$W/$s.out" 2>&1 || rc=1
grep -v '^ok' "$W/$s.out" | sed "s/^/$s: /" | cut -c1-300; done
cat "$W"/*.out | awk '/ of [0-9]+ steps passed$/ {a+=$1; b+=$3} END {print "all sections: " a+0 " of " b+0 " steps passed"}'
rm -rf "$W"; exit $rc

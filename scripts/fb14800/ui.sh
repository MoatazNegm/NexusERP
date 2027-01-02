#!/bin/bash
# FB14810 to FB14826 (t271, first screen and opening balances on the Finance Dashboard): [UI_TMP=<short folder for the browser>] PW_DIR=<folder with node_modules/playwright> CHROME=<chrome> bash ui.sh <BUILT tree with node_modules> <out dir>. One private server and a browser, no outside network, made-up data.
set -u; HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?built tree}" && pwd); mkdir -p "${2:?out dir}"; OUT=$(cd "$2" && pwd); N=$(readlink -f "$(command -v "${NODE:-node}")"); ulimit -c 0
W=$(mktemp -d "$OUT/fb14800ui-XXXXXX") || exit 2; mkdir -p "$W/data/uploads" "$W/tmp" "$W/app/node_modules"
tar -C "$TREE" --exclude=.git --exclude=node_modules --exclude='db.sandbox.*' --exclude=uploads -cf - . | tar -C "$W/app" -xf -
"$N" "$HERE/seed.mjs" "$W/data/db.json" "$(sed -n 's/.*CURRENT_SCHEMA_VERSION = \([0-9]*\).*/\1/p' "$TREE/server.js" | head -1)" || exit 3
unshare -m -n --propagation private bash -c 'PATH=$PATH:/usr/sbin:/sbin
W=$1 T=$2 N=$3 U=$4 OUT=$5; ip link set lo up; for d in /root/.erp-keys /home/erp/secrets; do [ -d $d ] && mount -t tmpfs none $d; done
mount --bind "$T/node_modules" "$W/app/node_modules"; mount --bind "$W/tmp" /mnt; cd "$W/app"
env -i PATH=/usr/bin:/bin HOME=$W PORT=19510 DB_PATH=$W/data/db.json UPLOADS_PATH=$W/data/uploads TURSO_ENABLED=0 "$N" server.js > "$W/server.log" 2>&1 & SP=$!
TMPDIR=${UI_TMP:-/mnt} BASE=http://127.0.0.1:19510 OUT=$OUT DB=$W/data/db.json timeout 560 "$N" "$U" > "$OUT/full-ui.log" 2>&1; kill $SP; wait $SP 2>/dev/null' _ "$W" "$TREE" "$N" "$HERE/ui.mjs" "$OUT"
case "$W" in "$OUT"/fb14800ui-*) rm -rf "$W";; esac
grep -E '^(PASS|FAIL)' "$OUT/full-ui.log" | cut -c1-600; G=$(grep -c ^PASS "$OUT/full-ui.log"); echo "FB14800 screens: $G of 17 steps passed"; [ "$G" = 17 ]

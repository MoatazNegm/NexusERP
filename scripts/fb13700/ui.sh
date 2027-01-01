#!/bin/bash
# FB13700 screens (FB13709, FB13710): [UI_TMP=<short folder for the browser>] PW_DIR=<folder with node_modules/playwright> CHROME=<chrome> bash ui.sh <BUILT tree with node_modules> <out dir>. Private server and browser, no outside network.
set -u; HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?built tree}" && pwd); mkdir -p "${2:?out dir}"; OUT=$(cd "$2" && pwd); NODE=${NODE:-node}; ulimit -c 0
W=$(mktemp -d "$OUT/fb13700ui-XXXXXX"); mkdir -p "$W/data/uploads" "$W/tmp" "$W/app"
tar -C "$TREE" --exclude=.git --exclude=node_modules --exclude='db.sandbox.*' --exclude=uploads -cf - . | tar -C "$W/app" -xf -; "$NODE" "$HERE/ui-seed.mjs" "$W/data/db.json" "$OUT" || exit 3
unshare -m -n --propagation private bash -c '
W=$1 T=$2 N=$3 U=$4 OUT=$5; ip link set lo up; for d in /root/.erp-keys /home/erp/secrets; do [ -d $d ] && mount -t tmpfs none $d; done
mkdir "$W/app/node_modules"; mount --bind "$T/node_modules" "$W/app/node_modules"; mount --bind "$W/tmp" /mnt; cd "$W/app"
env -i PATH=/usr/bin:/bin HOME=$W PORT=19420 DB_PATH=$W/data/db.json UPLOADS_PATH=$W/data/uploads TURSO_ENABLED=0 "$N" server.js > "$W/server.log" 2>&1 & SP=$!
TMPDIR=${UI_TMP:-/mnt} BASE=http://127.0.0.1:19420 OUT=$OUT TREE=$W/app timeout 500 "$N" "$U" > "$OUT/full-ui.log" 2>&1; kill $SP; wait $SP 2>/dev/null' _ "$W" "$TREE" "$(readlink -f "$(command -v "$NODE")")" "$HERE/ui.mjs" "$OUT"
case "$W" in "$OUT"/fb13700ui-*) rm -rf "$W";; esac
grep -E '^(PASS|FAIL)' "$OUT/full-ui.log" | cut -c1-500; N=$(grep -c ^PASS "$OUT/full-ui.log"); echo "FB13700 screens: $N of 4 steps passed"; [ "$N" = 4 ]

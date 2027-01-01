#!/bin/bash
# FB12980 section E (screens): PW_DIR=<folder with node_modules/playwright> CHROME=<chrome> bash ui.sh <BUILT tree with node_modules> <out dir>. Private server and browser, no outside network.
set -u; HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?built tree}" && pwd); mkdir -p "${2:?out dir}"; OUT=$(cd "$2" && pwd); NODE=${NODE:-node}
W=$(mktemp -d "$OUT/fb12980ui-XXXXXX"); mkdir -p "$W/data/uploads" "$W/tmp" "$W/app"
tar -C "$TREE" --exclude=.git --exclude=node_modules --exclude='db.sandbox.*' --exclude=uploads -cf - . | tar -C "$W/app" -xf -; "$NODE" "$HERE/seed.mjs" "$W/data/db.json"
unshare -m -n --propagation private bash -c '
W=$1 T=$2 N=$3 U=$4 OUT=$5; ip link set lo up; for d in /root/.erp-keys /home/erp/secrets; do [ -d $d ] && mount -t tmpfs none $d; done
mkdir "$W/app/node_modules"; mount --bind "$T/node_modules" "$W/app/node_modules"; mount --bind "$W/tmp" /mnt; cd "$W/app"
env -i PATH=/usr/bin:/bin HOME=$W PORT=19400 DB_PATH=$W/data/db.json UPLOADS_PATH=$W/data/uploads TURSO_ENABLED=0 "$N" server.js > "$W/server.log" 2>&1 & SP=$!
TMPDIR=/mnt BASE=http://127.0.0.1:19400 OUT=$OUT timeout 300 "$N" "$U" > "$OUT/full-E.log" 2>&1; kill $SP; wait $SP 2>/dev/null' _ "$W" "$TREE" "$(readlink -f "$(command -v "$NODE")")" "$HERE/ui.mjs" "$OUT"
rm -rf "$W"; grep -E '^(PASS|FAIL)' "$OUT/full-E.log" | cut -c1-400; echo "FB12980 E: $(grep -c ^PASS "$OUT/full-E.log") of 3 steps passed"

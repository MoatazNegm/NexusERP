#!/bin/bash
# FB4500 launcher: ONE private test server on made-up data (seed.mjs), then one check script against it.
# usage: TMPDIR=<folder under /home> NODE=<node> [PY=<python with playwright>] launch.sh <app tree> <port> <script.mjs|script.py> [section]
# It copies <app tree> into a throwaway folder (identity gate line commented out there only), seeds made-up data, starts the server
# with Turso off, no Dropbox, mail off, loopback only (as root: unshare -m -n, the secret key folders hidden from this server only),
# runs the script with BASE / OUT_DIR / APP_DIR / SECTION, stops that server by its own PID, keeps its server log in the out dir and deletes the throwaway folder (KEEP=1 keeps it).
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "${1:?app tree}" && pwd); P=${2:?port}; S=${3:?script}; SEC=${4:-all}; NODE=${NODE:-node}
[ -n "${TMPDIR:-}" ] && [ -d "$TMPDIR" ] || { echo "set TMPDIR to an existing folder (not the root disk); stop"; exit 2; }
case "$(df -P "$TMPDIR" | awk 'NR==2{print $6}')" in /) echo "TMPDIR is on the root disk; stop"; exit 2;; esac
W=$(mktemp -d "$TMPDIR/fb4500-XXXXXX") || exit 2
case "$W" in /*/fb4500-*) ;; *) echo "no throwaway folder made; stop"; exit 2;; esac
mkdir -p "$W/app" "$W/data/uploads" "$W/out"
XD="--exclude=dist"; [ "${WITH_DIST:-0}" = 1 ] && XD=""
tar -C "$APP" --exclude=.git --exclude=node_modules $XD --exclude='db.sandbox.*' --exclude=uploads -cf - . | tar -C "$W/app" -xf -
mkdir -p "$W/app/scripts/fb4500/ui"; cp "$HERE/ui/entry.tsx" "$HERE/ui/page.html" "$W/app/scripts/fb4500/ui/" # the screen harness (section U), also for an older tree
ln -sfn "$APP/node_modules" "$W/app/node_modules" 2>/dev/null
[ -e "$W/app/node_modules/esbuild" ] || ln -sfn /home/erp/NexusERP/node_modules "$W/app/node_modules"
sed -i 's|^app.use(createIdentityGate(|// throwaway copy: identity gate off // app.use(createIdentityGate(|' "$W/app/server.js"
"$NODE" "$HERE/seed.mjs" "$W/data/db.json" || exit 3
ISO=""; [ "$(id -u)" = 0 ] && command -v unshare >/dev/null && ISO="unshare -m -n --propagation private"
$ISO bash -c '
if [ -n "'"$ISO"'" ]; then ip link set lo up; for d in /root/.erp-keys /home/erp/secrets; do [ -d "$d" ] && mount -t tmpfs tmpfs "$d"; done; fi
cd "'"$W/app"'"
env -i PATH=/usr/bin:/bin HOME="'"$W"'" PORT='"$P"' DB_PATH="'"$W"'/data/db.json" UPLOADS_PATH="'"$W"'/data/uploads" TURSO_ENABLED=0 "'"$NODE"'" server.js > "'"$W"'/data/server.log" 2>&1 &
SP=$!
for i in $(seq 1 80); do "'"$NODE"'" -e "fetch(\"http://127.0.0.1:'"$P"'/api/health\").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" && break; sleep 0.5; done
case "'"$S"'" in *.py) RUNNER="'"${PY:-python3}"' -I";; *) RUNNER="'"$NODE"'";; esac
BASE=http://127.0.0.1:'"$P"' OUT_DIR="'"$W"'/out" APP_DIR="'"$W"'/app" SRC_DIR="'"$APP"'" SECTION="'"$SEC"'" NODE="'"$NODE"'" CHROME="'"${CHROME:-}"'" PAGE_PORT="'"${PAGE_PORT:-0}"'" $RUNNER "'"$S"'"
RC=$?; kill $SP; wait $SP 2>/dev/null; exit $RC'
RC=$?; [ -n "${OUT:-}" ] && [ -d "$OUT" ] && cp "$W/data/server.log" "$OUT/server-$P.log" 2>/dev/null
if [ "${KEEP:-0}" = 1 ]; then echo "throwaway folder kept: $W"; else case "$W" in /*/fb4500-*) rm -rf -- "$W";; esac; fi
exit $RC

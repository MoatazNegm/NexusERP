#!/bin/bash
# Round 1325 API runner (ERP-STOCK-DUPPART-ALLOC) on ONE private server (made-up data only).
# usage: APP=<app tree> scripts/r1325/run-private.sh PORT SCRIPT.mjs   (APP default: this tree; NODE= node binary; SEEDJS= seed script)
#        the seed is scripts/r1325/seed.mjs of THIS tree, so the base tree runs on the same made-up data
# It copies this app tree into a throwaway folder (identity gate line commented out there only, never in the tree), seeds made-up
# data (seed.mjs), starts the server with Turso off, no Dropbox, no mail, loopback only when run as root (unshare -n), runs the
# script with BASE / SBFILE / OUT_DIR, then stops that server by its own PID and leaves the throwaway folder for reading.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); APP=${APP:-$(cd "$HERE/../.." && pwd)}
P=${1:-10100}; S=${2:-$HERE/sheets.mjs}; NODE=${NODE:-node}
# TMPDIR must name an existing folder off the root disk (e.g. under /home); without it nothing is written and the launcher stops
[ -n "${TMPDIR:-}" ] && [ -d "$TMPDIR" ] || { echo "set TMPDIR to an existing folder (not the root disk); stop"; exit 2; }
case "$(df -P "$TMPDIR" | awk 'NR==2{print $6}')" in /) echo "TMPDIR is on the root disk; stop"; exit 2;; esac
W=$(mktemp -d "$TMPDIR/r1325-XXXXXX") || exit 2
case "$W" in /*/r1325-*) ;; *) echo "no throwaway folder made; stop"; exit 2;; esac
mkdir -p "$W/app" "$W/data/uploads" "$W/out"
# WITH_DIST=1 (R48 release 2, full-app Ledger checks): the built app (dist/, from 'vite build' in this tree) is copied too
XD="--exclude=dist"; [ "${WITH_DIST:-0}" = 1 ] && { [ -f "$APP/dist/index.html" ] || { echo "WITH_DIST=1 but no dist/index.html: run vite build first; stop"; exit 2; }; XD=""; }
tar -C "$APP" --exclude=.git --exclude=node_modules $XD --exclude='db.sandbox.*' --exclude=uploads -cf - . | tar -C "$W/app" -xf -
ln -sfn "$APP/node_modules" "$W/app/node_modules"
sed -i 's|^app.use(createIdentityGate(|// throwaway copy: identity gate off // app.use(createIdentityGate(|' "$W/app/server.js"
"$NODE" "${SEEDJS:-$HERE/seed.mjs}" "$W/data/db.json" "$W/app/db.sandbox.mu_adm.json" || exit 3
# as root: own mount + network namespace, loopback only, the secret key folders hidden from this server process only
ISO=""; [ "$(id -u)" = 0 ] && command -v unshare >/dev/null && ISO="unshare -m -n --propagation private"
$ISO bash -c '
if [ -n "'"$ISO"'" ]; then ip link set lo up; for d in /root/.erp-keys /home/erp/secrets; do [ -d "$d" ] && mount -t tmpfs tmpfs "$d"; done; fi
cd "'"$W/app"'"
env -i PATH=/usr/bin:/bin HOME="'"$W"'" PORT='"$P"' DB_PATH="'"$W"'/data/db.json" UPLOADS_PATH="'"$W"'/data/uploads" TURSO_ENABLED=0 "'"$NODE"'" server.js > "'"$W"'/data/server.log" 2>&1 &
SP=$!
for i in $(seq 1 80); do "'"$NODE"'" -e "fetch(\"http://127.0.0.1:'"$P"'/api/health\").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" && break; sleep 0.5; done
case "'"$S"'" in *.py) RUNNER="'"${PY:-python3}"' -I";; *) RUNNER="'"$NODE"'";; esac
BASE=http://127.0.0.1:'"$P"' SBFILE="'"$W"'/app/db.sandbox.mu_adm.json" OUT_DIR="'"$W"'/out" VARIANT=app NODE="'"$NODE"'" $RUNNER "'"$S"'"
RC=$?; kill $SP; wait $SP 2>/dev/null; exit $RC'
RC=$?; echo "throwaway folder: $W"; exit $RC

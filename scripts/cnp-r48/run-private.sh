#!/bin/bash
# R48 CnP API runner on ONE private server (made-up data only).
# usage: scripts/cnp-r48/run-private.sh [PORT] [SCRIPT.mjs|SCRIPT.py]   (default 8610, scripts/cnp-r48/wpb.mjs; NODE= node binary,
#        PY= python for a .py script, SEED= cnp (default) or cnpmany)
# It copies this app tree into a throwaway folder (identity gate line commented out there only, never in the tree), seeds made-up
# data (seed.mjs), starts the server with Turso off, no Dropbox, no mail, loopback only when run as root (unshare -n), runs the
# script with BASE / SBFILE / OUT_DIR, then stops that server by its own PID and leaves the throwaway folder for reading.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); APP=$(cd "$HERE/../.." && pwd)
P=${1:-8610}; S=${2:-$HERE/wpb.mjs}; NODE=${NODE:-node}
mkdir -p "${TMPDIR:-/tmp}" || exit 2
W=$(mktemp -d "${TMPDIR:-/tmp}/cnp-r48-XXXXXX") || exit 2
case "$W" in /*/cnp-r48-*) ;; *) echo "no throwaway folder made; stop"; exit 2;; esac
mkdir -p "$W/app" "$W/data/uploads" "$W/out"
tar -C "$APP" --exclude=.git --exclude=node_modules --exclude=dist --exclude='db.sandbox.*' --exclude=uploads -cf - . | tar -C "$W/app" -xf -
ln -sfn "$APP/node_modules" "$W/app/node_modules"
sed -i 's|^app.use(createIdentityGate(|// throwaway copy: identity gate off // app.use(createIdentityGate(|' "$W/app/server.js"
"$NODE" "$HERE/seed.mjs" "${SEED:-cnp}" "$W/data/db.json" "$W/app/db.sandbox.mu_adm.json" || exit 3
ISO=""; [ "$(id -u)" = 0 ] && command -v unshare >/dev/null && ISO="unshare -n"
$ISO bash -c '
[ -n "'"$ISO"'" ] && ip link set lo up
cd "'"$W/app"'"
env -i PATH=/usr/bin:/bin HOME="'"$W"'" PORT='"$P"' DB_PATH="'"$W"'/data/db.json" UPLOADS_PATH="'"$W"'/data/uploads" TURSO_ENABLED=0 "'"$NODE"'" server.js > "'"$W"'/data/server.log" 2>&1 &
SP=$!
for i in $(seq 1 80); do "'"$NODE"'" -e "fetch(\"http://127.0.0.1:'"$P"'/api/health\").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" && break; sleep 0.5; done
case "'"$S"'" in *.py) RUNNER="'"${PY:-python3}"' -I";; *) RUNNER="'"$NODE"'";; esac
BASE=http://127.0.0.1:'"$P"' SBFILE="'"$W"'/app/db.sandbox.mu_adm.json" OUT_DIR="'"$W"'/out" VARIANT=app NODE="'"$NODE"'" $RUNNER "'"$S"'"
RC=$?; kill $SP; wait $SP 2>/dev/null; exit $RC'
RC=$?; echo "throwaway folder: $W"; exit $RC

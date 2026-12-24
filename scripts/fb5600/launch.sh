#!/bin/bash
# FB5600 launcher (critical t98, ERP-ORDER-STALE-SAVE; copy of scripts/fb5700/launch.sh, identity gate ON unless GATE=off): ONE private test server on
# made-up data (seed.mjs), then one check script. With PHASES=2 the script runs twice (PHASE=1, then the server is stopped by its own PID
# and started again on the SAME data file, then PHASE=2): the persistence check.
# usage: TMPDIR=<folder under /home> NODE=<node> [PHASES=2] launch.sh <app tree> <port> <script.mjs> [section]
# It copies <app tree> into a throwaway folder (server.js UNCHANGED: every user signs in with POST /api/v1/login and sends only the session
# cookie), seeds made-up data, starts the server with Turso off, no Dropbox, mail off (empty mail server in the made-up settings), loopback
# only (as root: unshare -m -n, the secret key folders hidden from this server only), stops that server by its own PID and leaves the
# throwaway folder (run.sh removes it).
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "${1:?app tree}" && pwd); P=${2:?port}; S=${3:?script}; SEC=${4:-all}; NODE=${NODE:-node}; PH=${PHASES:-1}
RUN=$NODE; case "$S" in *.py) RUN=${PY:-python3};; esac
[ -n "${TMPDIR:-}" ] && [ -d "$TMPDIR" ] || { echo "set TMPDIR to an existing folder (not the root disk); stop"; exit 2; }
case "$(df -P "$TMPDIR" | awk 'NR==2{print $6}')" in /) echo "TMPDIR is on the root disk; stop"; exit 2;; esac
W=$(mktemp -d "$TMPDIR/fb5600-XXXXXX") || exit 2
case "$W" in /*/fb5600-*) ;; *) echo "no throwaway folder made; stop"; exit 2;; esac
mkdir -p "$W/app" "$W/data/uploads" "$W/out"
XD="--exclude=dist"; [ "${WITH_DIST:-0}" = 1 ] && XD=""
tar -C "$APP" --exclude=.git --exclude=node_modules $XD --exclude='db.sandbox.*' --exclude=uploads -cf - . | tar -C "$W/app" -xf -
ln -sfn "$APP/node_modules" "$W/app/node_modules" 2>/dev/null
[ -e "$W/app/node_modules/express" ] || ln -sfn /home/erp/NexusERP/node_modules "$W/app/node_modules"
# GATE=off (only section U, the screens): the identity gate line is commented out in the THROWAWAY copy (as the regression gate-off copies do); callers
# then name themselves with the x-user header.
[ "${GATE:-on}" = off ] && sed -i 's|^app.use(createIdentityGate(|// throwaway copy: identity gate off // app.use(createIdentityGate(|' "$W/app/server.js"
echo "identity gate lines (1 = ON): $(grep -c '^app.use(createIdentityGate(' "$W/app/server.js")"
"$NODE" "$HERE/seed.mjs" "$W/data/db.json" || exit 3
ISO=""; [ "$(id -u)" = 0 ] && command -v unshare >/dev/null && ISO="unshare -m -n --propagation private"
$ISO bash -c '
if [ -n "'"$ISO"'" ]; then ip link set lo up; for d in /root/.erp-keys /home/erp/secrets; do [ -d "$d" ] && mount -t tmpfs tmpfs "$d"; done; fi
cd "'"$W/app"'"
RC=0
for PHASE in $(seq 1 '"$PH"'); do
  env -i PATH=/usr/bin:/bin HOME="'"$W"'" PORT='"$P"' DB_PATH="'"$W"'/data/db.json" UPLOADS_PATH="'"$W"'/data/uploads" TURSO_ENABLED=0 "'"$NODE"'" server.js >> "'"$W"'/data/server.log" 2>&1 &
  SP=$!
  for i in $(seq 1 80); do "'"$NODE"'" -e "fetch(\"http://127.0.0.1:'"$P"'/api/health\").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" && break; sleep 0.5; done
  echo "server pid $SP phase $PHASE"
  BASE=http://127.0.0.1:'"$P"' DBFILE="'"$W"'/data/db.json" OUT_DIR="'"$W"'/out" SECTION="'"$SEC"'" PHASE=$PHASE "'"$RUN"'" "'"$S"'" || RC=1
  kill $SP; wait $SP 2>/dev/null
done
exit $RC'
RC=$?; echo "throwaway folder: $W"; exit $RC

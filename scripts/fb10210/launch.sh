#!/bin/bash
# FB10210 launcher (as scripts/fb5500/launch.sh, identity gate always ON): ONE private test server on made-up data (seed.mjs), then api.mjs.
# usage: TMPDIR=<folder under /home> NODE=<node> launch.sh <app tree with its own node_modules> <port>
# The server runs as root in its own unshare -m -n sandbox (loopback only, Turso off, no Dropbox, mail off), with the two secret key folders
# covered by empty tmpfs mounts for this sandbox only; if either cover fails, it stops before the server starts.
set -u
HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "${1:?app tree}" && pwd); P=${2:?port}; NODE=${NODE:-node}
[ -n "${TMPDIR:-}" ] && [ -d "$TMPDIR" ] || { echo "set TMPDIR to an existing folder (not the root disk); stop"; exit 2; }
case "$(df -P "$TMPDIR" | awk 'NR==2{print $6}')" in /) echo "TMPDIR is on the root disk; stop"; exit 2;; esac
[ "$(id -u)" = 0 ] && command -v unshare >/dev/null || { echo "no private sandbox possible; stop"; exit 2; }
[ -e "$APP/node_modules/express" ] || { echo "no node_modules in the app tree (npm ci there first); stop"; exit 2; }
W=$(mktemp -d "$TMPDIR/fb10210-XXXXXX") || exit 2
case "$W" in /*/fb10210-*) ;; *) echo "no throwaway folder made; stop"; exit 2;; esac
mkdir -p "$W/app" "$W/data/uploads"
tar -C "$APP" --exclude=.git --exclude=node_modules --exclude=dist --exclude='db.sandbox.*' --exclude=uploads -cf - . | tar -C "$W/app" -xf -
ln -sfn "$APP/node_modules" "$W/app/node_modules"
echo "identity gate lines (1 = ON): $(grep -c '^app.use(createIdentityGate(' "$W/app/server.js")"
"$NODE" "$HERE/seed.mjs" "$W/data/db.json" || exit 3
unshare -m -n --propagation private bash -c '
ip link set lo up
for d in /root/.erp-keys /home/erp/secrets; do mount -t tmpfs tmpfs "$d" && mountpoint -q "$d" || { echo "a secret folder could not be covered; stop"; exit 9; }; done
echo "secret folders covered"
cd "'"$W/app"'"
env -i PATH=/usr/bin:/bin HOME="'"$W"'" TMPDIR="'"$W"'" PORT='"$P"' DB_PATH="'"$W"'/data/db.json" UPLOADS_PATH="'"$W"'/data/uploads" TURSO_ENABLED=0 "'"$NODE"'" server.js >> "'"$W"'/data/server.log" 2>&1 &
SP=$!
for i in $(seq 1 80); do "'"$NODE"'" -e "fetch(\"http://127.0.0.1:'"$P"'/api/health\").then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" && break; sleep 0.5; done
echo "server pid $SP"
RC=0
BASE=http://127.0.0.1:'"$P"' DBFILE="'"$W"'/data/db.json" "'"$NODE"'" "'"$HERE/api.mjs"'" || RC=1
kill $SP; wait $SP 2>/dev/null
exit $RC'
RC=$?; echo "throwaway folder: $W"; exit $RC

#!/bin/bash
# FB9100 screen check: bash run-ui.sh <checkout> [new empty dir] [node_modules] : build + headless browser
set -e
here=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd); work=${2:-$(mktemp -d "${TMPDIR:-/tmp}/fb9100-XXXXXX")}; mods=${3:-$src/node_modules}
[ -d "$mods/vite" ] || { echo "no node_modules at $mods"; exit 2; }
mkdir -p "$work"; work=$(cd "$work" && pwd); [ -z "$(ls -A "$work")" ] || { echo "work dir not empty"; exit 2; }
mkdir "$work/src"; (cd "$src" && tar --exclude=./node_modules --exclude=./.git --exclude=./test-sheets --exclude='./*.zip' -cf - .) | tar -xf - -C "$work/src"
ln -s "$mods" "$work/src/node_modules"
PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-/home/qlean/pw/browsers} timeout 280 unshare -m -n -p -f --mount-proc bash -c 'for d in /home/erp /root/.erp-keys /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; cd "$1/src"; node node_modules/vite/bin/vite.js build > "$1/build.log" 2>&1; cd "$0"; PYTHONDONTWRITEBYTECODE=1 /home/qlean/pw/venv/bin/python ui.py "$1"' "$here" "$work" </dev/null

#!/bin/bash
# FB9520: bash run.sh <checkout> [new empty dir] [node_modules] : private no-network server, made-up data
set -e
here=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd); work=${2:-$(mktemp -d "${TMPDIR:-/tmp}/fb9520-XXXXXX")}; mods=${3:-$src/node_modules}
[ -d "$mods/express" ] || { echo "no node_modules at $mods (npm ci of the checkout, outside /home/erp)"; exit 2; }
mkdir -p "$work"; work=$(cd "$work" && pwd); [ -z "$(ls -A "$work")" ] || { echo "work dir not empty"; exit 2; }
mkdir "$work/src"; (cd "$src" && tar --exclude=./node_modules --exclude=./.git --exclude=./test-sheets --exclude='./*.zip' -cf - .) | tar -xf - -C "$work/src"
ln -s "$mods" "$work/src/node_modules"
timeout 250 unshare -m -n -p -f --mount-proc bash -c 'for d in /home/erp /root/.erp-keys /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; cd "$1"; PYTHONDONTWRITEBYTECODE=1 python3 "$0" "$2"' "$here/e2e.py" "$here" "$work" </dev/null

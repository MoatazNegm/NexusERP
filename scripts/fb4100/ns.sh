#!/bin/bash
# fb4100: run a command in a private network and mount space (no outside network, secret folders and live data hidden).
# usage: ns.sh <app tree> <run dir> <command...>
TREE=$(readlink -f "$1"); RUN=$(readlink -f "$2"); shift 2
NODE_BIN=${NODE_BIN:-/root/.nvm/versions/node/v20.20.2/bin}
NM=${NM:-/home/erp/NexusERP/node_modules}
mkdir -p "$RUN" "$TREE/node_modules" "$RUN/nm-up" "$RUN/nm-work" "$RUN/tmp" "$RUN/home"
exec unshare -m -n --propagation private bash -c '
set -e
TREE="$1"; RUN="$2"; NODE_BIN="$3"; NM="$4"; shift 4
ip link set lo up
for d in /home/erp/secrets /root/.erp-keys /home/erp/data /root/.qlean-keys /root/.ssh; do [ -d "$d" ] && mount -t tmpfs tmpfs "$d"; done
for f in /root/AI_erp2 /root/AI_erp /root/topstor/AI_erp /root/topstor/AI_1 /root/*.key /root/.vercel.key /root/.rndr2 /root/.git-credentials; do [ -f "$f" ] && mount --bind /dev/null "$f"; done
# a tree that has its own node_modules (or a link to one) keeps it
if [ ! -L "$TREE/node_modules" ] && [ -z "$(ls -A "$TREE/node_modules")" ]; then mount -t overlay overlay -o lowerdir="$NM",upperdir="$RUN/nm-up",workdir="$RUN/nm-work" "$TREE/node_modules"; fi
cd "$TREE"
exec env -i PATH="$NODE_BIN:/usr/local/bin:/usr/bin:/bin:/usr/sbin" HOME="$RUN/home" TMPDIR="$RUN/tmp" LANG=en_US.UTF-8 PLAYWRIGHT_BROWSERS_PATH=/home/qlean/pw/browsers "$@"
' ns "$TREE" "$RUN" "$NODE_BIN" "$NM" "$@"

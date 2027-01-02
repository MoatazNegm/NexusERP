#!/bin/bash
# FB14800 to FB14809 and FB14827 (t271, opening balances and more on the Finance Dashboard, on the server): TMPDIR=<folder under /home> bash run.sh <tree with node_modules> [port]. One private server, loopback only, secret folders hidden, made-up data. Screens: ui.sh.
H=$(cd "$(dirname "$0")" && pwd); T=$(cd "${1:?tree}" && pwd) || exit 2; N=$(readlink -f "$(command -v "${NODE:-node}")"); W=$(mktemp -d "${TMPDIR:?a folder under /home}/fb14800-XXXXXX") || exit 2
unshare -m -n --propagation private bash -c 'PATH=$PATH:/usr/sbin:/sbin; for d in /root/.erp-keys /home/erp/secrets /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up
exec env -i PATH=/usr/bin:/bin HOME="$1" TMPDIR="$1" timeout 300 "$2" "$3/live.mjs" "$4" "$5"' _ "$W" "$N" "$H" "$T" "${2:-19500}"; R=$?
case "$W" in */fb14800-*) rm -rf "$W";; esac; exit $R

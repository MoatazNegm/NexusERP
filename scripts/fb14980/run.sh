#!/bin/bash
# FB14980 to FB14988 (t275: no cent stays open because of the exchange rate, on the server): TMPDIR=<folder under /home> bash run.sh <tree with node_modules> [port]. One private server, loopback only, secret folders hidden, made-up data. Screens: ui.sh.
H=$(cd "$(dirname "$0")" && pwd); T=$(cd "${1:?tree}" && pwd) || exit 2; N=$(readlink -f "$(command -v "${NODE:-node}")"); W=$(mktemp -d "${TMPDIR:?a folder under /home}/fb14980-XXXXXX") || exit 2
unshare -m -n --propagation private bash -c 'PATH=$PATH:/usr/sbin:/sbin; for d in /root/.erp-keys /home/erp/secrets /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up
exec env -i PATH=/usr/bin:/bin HOME="$1" TMPDIR="$1" timeout 300 "$2" "$3/live.mjs" "$4" "$5"' _ "$W" "$N" "$H" "$T" "${2:-19560}"; R=$?
case "$W" in */fb14980-*) rm -rf "$W";; esac; exit $R

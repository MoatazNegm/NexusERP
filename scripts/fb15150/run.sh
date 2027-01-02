#!/bin/bash
# FB15150 to FB15159 (t301, a sandbox does not reach the storage of live): TMPDIR=<folder under /home> bash run.sh <tree with node_modules> [port]. As root. One private server at a time, loopback only, secret folders hidden, made-up data.
H=$(cd "$(dirname "$0")" && pwd); T=$(cd "${1:?tree}" && pwd) || exit 2; N=$(readlink -f "$(command -v "${NODE:-node}")"); W=$(mktemp -d "${TMPDIR:?a folder under /home}/fb15150-XXXXXX") || exit 2
unshare -m -n -p -f --propagation private bash -c 'PATH=$PATH:/usr/sbin:/sbin; mount -t proc proc /proc; for d in /root/.erp-keys /home/erp/secrets /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; mount -t tmpfs tmpfs /tmp
exec env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin LANG=C.UTF-8 HOME="$1" TMPDIR="$1" timeout 600 "$2" "$3/live.mjs" "$4" "$5"' _ "$W" "$N" "$H" "$T" "${2:-19850}"; R=$?
case "$W" in */fb15150-*) rm -rf "$W";; esac; exit $R

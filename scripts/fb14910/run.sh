#!/bin/bash
# FB14910 to FB14917 (t267, a full backup with links in the uploads folder): TMPDIR=<folder under /home> bash run.sh <tree with node_modules> [port]. As root. One private server at a time, loopback only, secret folders hidden, made-up data, small disks in memory.
H=$(cd "$(dirname "$0")" && pwd); T=$(cd "${1:?tree}" && pwd) || exit 2; N=$(readlink -f "$(command -v "${NODE:-node}")"); W=$(mktemp -d "${TMPDIR:?a folder under /home}/fb14910-XXXXXX") || exit 2
unshare -m -n -p -f --propagation private bash -c 'PATH=$PATH:/usr/sbin:/sbin; mount -t proc proc /proc; for d in /root/.erp-keys /home/erp/secrets /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; mount -t tmpfs tmpfs /tmp; mkdir /tmp/d2; mount -t tmpfs tmpfs /tmp/d2
exec env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin LANG=C.UTF-8 HOME="$1" TMPDIR="$1" DISK2=/tmp/d2 timeout 400 "$2" "$3/live.mjs" "$4" "$5"' _ "$W" "$N" "$H" "$T" "${2:-19620}"; R=$?
case "$W" in */fb14910-*) rm -rf "$W";; esac; exit $R

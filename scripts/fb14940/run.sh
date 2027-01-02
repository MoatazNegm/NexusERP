#!/bin/bash
# FB14940 to FB14947 (t266, t267, t268, t274 together: backup with every trouble at once, then a restore, every file compared): TMPDIR=<folder under /home> bash run.sh <tree with node_modules> [port]. As root. One private server at a time, loopback only, secret folders hidden, made-up data, small disks in memory.
H=$(cd "$(dirname "$0")" && pwd); T=$(cd "${1:?tree}" && pwd) || exit 2; N=$(readlink -f "$(command -v "${NODE:-node}")"); W=$(mktemp -d "${TMPDIR:?a folder under /home}/fb14940-XXXXXX") || exit 2
unshare -m -n -p -f --propagation private bash -c 'PATH=$PATH:/usr/sbin:/sbin; mount -t proc proc /proc; for d in /root/.erp-keys /home/erp/secrets /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; mount -t tmpfs tmpfs /tmp; mkdir -p /tmp/small/data /tmp/small/app /tmp/small/other /tmp/small/up; for d in data app other up; do mount -t tmpfs -o size=8m tmpfs /tmp/small/$d; done
exec env -i PATH=/usr/bin:/bin:/usr/sbin:/sbin LANG=C.UTF-8 HOME="$1" TMPDIR="$1" timeout 400 "$2" "$3/live.mjs" "$4" "$5"' _ "$W" "$N" "$H" "$T" "${2:-19740}"; R=$?
case "$W" in */fb14940-*) rm -rf "$W";; esac; exit $R

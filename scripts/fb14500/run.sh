#!/bin/bash
# bash run.sh <tree with node_modules> [words of cases] : FB14500, what stops a full restore stops it before anything is replaced. One private server,
# no network but loopback, secret folders hidden, made-up data; small disks and read-only folders are mounts of its own namespace.
H=$(cd "$(dirname "$0")" && pwd); T=$(cd "$1" && pwd) || exit 2; shift; N=$(command -v node); W=$(mktemp -d "${TMPDIR:-/tmp}/fb14500r-XXXX"); export H T N W; export PATH=$PATH:/usr/sbin:/sbin
timeout 900 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp/secrets /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up
TMPDIR=$W exec "$N" "$H/restore.mjs" "$T" "$@"' run "$@" </dev/null > "$W/out" 2>&1; rc=$?
grep -v '^ok' "$W/out" | cut -c1-600; rm -rf "$W"; exit $rc

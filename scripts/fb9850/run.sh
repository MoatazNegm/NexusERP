#!/bin/bash
# bash run.sh <tree>  : private no-network server, secret folders hidden, made-up data, sign-in check on
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd)
W=$(mktemp -d "${TMPDIR:-/tmp}/fb9850-XXXXXX")
timeout 120 unshare -m -n bash -c 'mount --make-rprivate /; for d in /home/erp/secrets /root/.erp-keys /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; exec env -u TURSO_URL -u TURSO_DATABASE_URL -u TURSO_AUTH_TOKEN -u TURSO_TOKEN -u NEXUS_API_KEYS -u RENDER node "$0/check.mjs" "$1" "$2"' "$H" "$src" "$W" </dev/null

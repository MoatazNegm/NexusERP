#!/bin/bash
# FB14320 (t260: several supplier invoices per supplier PO, payments on them, payment schedule): run.sh <app tree with node_modules> <out dir>
# The joined trial scripts/t260/live.mjs on its own private server (made-up data, Turso / Dropbox / mail off, loopback only); its scenarios in their order are FB14320 to FB14332, then FB14355 and FB14356.
set -u; HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); mkdir -p "${2:?out dir}"; OUT=$(cd "$2" && pwd); NODE=$(readlink -f "$(command -v "${NODE:-node}")"); EXP=15
W=$(mktemp -d "$OUT/fb14320-XXXXXX") || exit 2
unshare -m -n --propagation private bash -c 'ip link set lo up; for d in /root/.erp-keys /home/erp/secrets; do [ -d $d ] && mount -t tmpfs none $d; done
cd "$1"; exec env -i PATH=/usr/bin:/bin:/usr/sbin HOME="$2" TMPDIR="$2" TURSO_ENABLED=0 timeout 300 "$3" scripts/t260/live.mjs "$1" "$4"' _ "$TREE" "$W" "$NODE" "${FB14320_PORT:-19460}" > "$OUT/full.log" 2>&1
case "$W" in "$OUT"/fb14320-*) rm -rf "$W";; esac
awk '/^(PASS|FAIL) /{ r=$1; $1=""; printf "%s FB%d%s\n", r, (n < 13 ? 14320 : 14342) + n, $0; n++ }' "$OUT/full.log" > "$OUT/steps.log"
N=$(grep -c '^PASS FB' "$OUT/steps.log"); echo "FB14320 all: $N of $EXP steps passed"; grep '^FAIL FB' "$OUT/steps.log" | cut -c1-500; grep '^SERVER' "$OUT/full.log"; [ "$N" = "$EXP" ]

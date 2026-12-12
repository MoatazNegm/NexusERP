#!/bin/bash
# FB3690 runner (round 1333 critical batch, ERP-AP-CONSUMED-UNKNOWN): run.sh <app tree> <out dir> [A|B|all]
# Section A (server, 7 checks): own-stock parts used up by production (source CONSUMED, no supplier, no PO) are no supplier payable and no
# 'Unknown' supplier in /api/v1/ap, the finance position, the supplier statement and the supplier ledger; a consumed part bought on a PO
# stays payable to its supplier; partly consumed, unbought parts, role variant, neighbours, and the shared AP function (shared/arap.js).
# Section B (screens, 4 checks): Finance > Ledger AP line and 'Costs without a supplier payable', the AR / AP lists, the AP master table.
# Every check script runs on its own fresh private server (made-up data seed.mjs, Turso / Dropbox / mail off, loopback only,
# secret folders hidden). Full detail goes to <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}; PY=${PY:-/home/qlean/pw/venv/bin/python}
mkdir -p "$OUT"; export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE PY
case "$SEC" in all) LIST="A B";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=$((9500 + RANDOM % 400))
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A) X=api.mjs;; B) X=ui.py;; *) echo "unknown section $S"; exit 2;; esac
  P=$((P + 1))
  bash "$HERE/launch.sh" "$TREE" $P "$HERE/$X" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB3690 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

#!/bin/bash
# FB3650 runner (round 1331 critical batch): run.sh <app tree> <out dir> [A|B|all]
# Section A (ERP-LEDGER-VAT-UNBOUGHT): Net VAT and input VAT only from bought parts (server finance position, Finance > Ledger, Tax Clearances).
# Section B (round 2, M1 + M2): Suppliers AP & Reporting 'All Suppliers Accounts Payable (AP) Master Table' and the Finance > Ledger cost
# lines (WIP, Company Realized Profit, Pipeline Projected, Costs without a supplier payable) count only bought parts; two servers: the
# section A data (B) and the same data plus ORD-V7..V9 (B2, SEED_VARIANT=B).
# Every check script runs on its own fresh private server (made-up data scripts/fb3650/seed.mjs, Turso / Dropbox / mail off, loopback only,
# secret folders hidden). Full detail goes to <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}; PY=${PY:-/home/qlean/pw/venv/bin/python}
mkdir -p "$OUT"; export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE PY
case "$SEC" in all) LIST="A B";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=$((9500 + RANDOM % 400))
: > "$OUT/summary.txt"
for S in $LIST; do
  # each entry: script:section-passed-to-the-script:seed-variant
  case "$S" in A) SCR="api.mjs:A: ui.py:A:";; B) SCR="ui.py:B: ui.py:B2:B";; *) echo "unknown section $S"; exit 2;; esac
  : > "$OUT/full-$S.log"
  for E in $SCR; do
    X=${E%%:*}; R=${E#*:}; XS=${R%%:*}; V=${R#*:}; P=$((P + 1))
    SEED_VARIANT="$V" bash "$HERE/launch.sh" "$TREE" $P "$HERE/$X" "$XS" >> "$OUT/full-$S.log" 2>&1
  done
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB3650 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

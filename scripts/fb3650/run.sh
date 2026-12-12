#!/bin/bash
# FB3650 runner (round 1331 critical batch, ERP-LEDGER-VAT-UNBOUGHT): run.sh <app tree> <out dir> [A|all]
# Section A: Net VAT and input VAT only from bought parts (server finance position, Finance > Ledger, Tax Clearances). The API and the
# screen script each run on their own fresh private server (made-up data scripts/fb3650/seed.mjs, Turso / Dropbox / mail off,
# loopback only, secret folders hidden). Full detail goes to <out dir>/full-A.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}; PY=${PY:-/home/qlean/pw/venv/bin/python}
mkdir -p "$OUT"; export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE PY
case "$SEC" in all) LIST="A";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=$((9500 + RANDOM % 400))
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A) SCR="api.mjs ui.py";; *) echo "unknown section $S"; exit 2;; esac
  for X in $SCR; do P=$((P + 1)); bash "$HERE/launch.sh" "$TREE" $P "$HERE/$X" "$S" >> "$OUT/full-$S.log" 2>&1; done
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB3650 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

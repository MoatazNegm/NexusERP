#!/bin/bash
# FB4750 runner (critical batch C2: ERP-HARDDEL-UNDELIVERED-PAY, ERP-ORDER-CREATE-NOGATE; sheet test-sheets/FB4750, ids FB4750-FB4767):
# run.sh <app tree> <out dir> [A|B|all]
# Section A (8 checks FB4750-FB4757): admin hard delete of an order with paid but undelivered POs keeps the money (supplier general wallet).
# Section B (8 checks FB4760-FB4767): the order create (POST /api/v1/orders) takes the order line role gate.
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only, secret folders hidden, see
# launch.sh). First port: FB4750_PORT (default 9200; each section uses the next one). Full detail: <out dir>/full-<section>.log; prints
# only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB4750_PORT:-9200}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A|B) ;; *) echo "unknown section $S"; exit 2;; esac
  P=$((P + 1))
  bash "$HERE/launch.sh" "$TREE" $P "$HERE/api.mjs" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  EXP=8; GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB4750 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

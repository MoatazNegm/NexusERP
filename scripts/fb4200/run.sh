#!/bin/bash
# FB4200 runner (ERP-UI-SUPPLIER-REFUND-ORDERS): run.sh <app tree> <out dir> [A|B|all]
# Section A (server, 7 checks FB4200-FB4206): a refund the supplier pays us may name ONE of our orders to that supplier (also an order
# whose PO money was released by a PO revert or a cancel / reopen); the money comes out of the supplier wallet exactly as a refund
# with the supplier only (AP, PO wallets, allocations unchanged); refusals, cancel / reopen / hard delete, roles, direct route, books.
# Section B (screens, 4 checks FB4207-FB4210): Ledger > Add entry offers / filters the orders, books one, Ledger tab equation and chip.
# Every section runs on its own fresh private server (made-up data seed.mjs, Turso / Dropbox / mail off, loopback only, secret folders
# hidden). Full detail goes to <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}; PY=${PY:-/home/qlean/pw/venv/bin/python}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE PY OUT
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
echo "FB4200 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

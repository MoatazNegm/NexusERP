#!/bin/bash
# FB5300 runner (critical C8: ERP-RECV-STOCK-DELETE, judge J-N9; sheet test-sheets/FB5300, ids FB5300-FB5385), identity gate ON:
# run.sh <app tree> <out dir> [A..I|all|A,C,...]
# A (6, FB5300-FB5305) receipts of own-stock parts refused, rows unchanged; B (5, FB5310-FB5314) other orders' reservations and stamped
# rows intact; C (7, FB5320-FB5326) legitimate receipts unchanged (procurement trading, manufacturing, stock order, ordered for stock,
# service); D (5, FB5330-FB5334) mixed stock + procurement line; E (6, FB5340-FB5345) older parts with no / other source, not ordered;
# F (10, FB5350-FB5359) update-component / line edit / order save cannot put a stock part on a PO status; G (5, FB5360-FB5364) keeper receive-and-deliver
# (R49), the other caller of the receipt; H (9, FB5370-FB5378) role matrix; I (6, FB5380-FB5385) persistence after a server restart.
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only, secret folders hidden, see
# launch.sh). First port: FB5300_PORT (default 18000; each section uses the next one). Full detail: <out dir>/full-<section>.log; prints
# only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D E F G H I";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB5300_PORT:-18000}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A|E|I) EXP=6;; B|D|G) EXP=5;; C) EXP=7;; F) EXP=10;; H) EXP=9;; *) echo "unknown section $S"; exit 2;; esac
  case "$S" in I) PH=2;; *) PH=1;; esac
  P=$((P + 1))
  PHASES=$PH bash "$HERE/launch.sh" "$TREE" $P "$HERE/api.mjs" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
  W=$(sed -n 's/^throwaway folder: //p' "$OUT/full-$S.log"); case "$W" in "$TMPDIR"/fb5300-*) rm -rf "$W";; esac
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB5300 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

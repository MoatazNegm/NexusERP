#!/bin/bash
# FB12980 runner (t224: several invoices per PO, due dates, payment schedule; ids FB12980-FB12995, FB13020-FB13039), identity gate ON:
# run.sh <app tree> <out dir> [A..D|F|G|all|A,C,...]
# A issue in parts (units of the lines) at any status, never more than ordered, own taxes per invoice, two users at once, double click, currency; B hub, void, correct, old invoices, one-invoice orders;
# C order edits against what is invoiced; D the payment schedule of an order and of a customer;
# F VAT, sale and profit per invoice; G older orders with lines stored without an id, a type changed after an invoice. (E, the screens: ui.sh)
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only in its own unshare -m -n sandbox, secret
# folders hidden, see launch.sh). Full detail: <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D F G";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB12980_PORT:-19300}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A|B) EXP=6;; D) EXP=5;; C|F) EXP=4;; G) EXP=8;; *) echo "unknown section $S"; exit 2;; esac
  P=$((P + 1))
  GATE=on PHASES=1 bash "$HERE/launch.sh" "$TREE" $P "$HERE/api.mjs" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
  W=$(sed -n 's/^throwaway folder: //p' "$OUT/full-$S.log"); case "$W" in "$TMPDIR"/fb12980-*) rm -rf "$W";; esac
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB12980 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

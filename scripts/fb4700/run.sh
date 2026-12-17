#!/bin/bash
# FB4700 runner (critical batch C1: ERP-CONSUME-NO-ROLEGATE, ERP-1339-O4, ERP-T73-ROUNDING, ERP-1334-NONCRIT (a), ERP-1340-R2-NOTES N3;
# sheet test-sheets/FB4700, ids FB4700-FB4744): run.sh <app tree> <out dir> [A|B|C|D|E|all]
# Section A (5 checks FB4700-FB4704): factory production actions only for factory / admin / management.
# Section B (5 checks FB4710-FB4714): order line / price writes refused for roles with no order-line screen.
# Section C (5 checks FB4720-FB4724): blanket close uses each call-off's AR figure (no phantom 0.01).
# Section D (5 checks FB4730-FB4734): a raise of a released PO part takes its units back from free stock.
# Section E (5 checks FB4740-FB4744): admin hard delete refused while the order's delivered POs carry supplier payments.
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only, secret folders hidden, see
# launch.sh). First port: FB4700_PORT (default 8400; each section uses the next one). Full detail: <out dir>/full-<section>.log; prints
# only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D E";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB4700_PORT:-8400}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A|B|C|D|E) ;; *) echo "unknown section $S"; exit 2;; esac
  P=$((P + 1))
  bash "$HERE/launch.sh" "$TREE" $P "$HERE/api.mjs" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  EXP=5; GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB4700 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

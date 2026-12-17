#!/bin/bash
# FB4800 runner (critical C3: ERP-ORDERNAME-CASE-VARIANT; sheet test-sheets/FB4800, ids FB4800-FB4872):
# run.sh <app tree> <out dir> [A..H|all|A,C,...]
# A (4 checks FB4800-FB4803) order typed in another case links to the customer; B (3, FB4810-FB4812) case + spaces;
# C (3, FB4820-FB4822) PUT edit of an order name; D (3, FB4830-FB4832) old case twins stay apart; E (3, FB4840-FB4842) exact names unchanged;
# F (7, FB4850-FB4856) orders typed before their customer exists and a customer created after case-variant orders; G (3, FB4860-FB4862) payment on a case-variant order lands on the
# customer; H (3, FB4870-FB4872) contracts and blanket call-offs.
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only, secret folders hidden, see
# launch.sh). First port: FB4800_PORT (default 12900; each section uses the next one). Full detail: <out dir>/full-<section>.log; prints
# only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D E F G H";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB4800_PORT:-12900}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A) EXP=4;; F) EXP=7;; B|C|D|E|G|H) EXP=3;; *) echo "unknown section $S"; exit 2;; esac
  P=$((P + 1))
  bash "$HERE/launch.sh" "$TREE" $P "$HERE/api.mjs" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
  W=$(sed -n 's/^throwaway folder: //p' "$OUT/full-$S.log"); case "$W" in "$TMPDIR"/fb4800-*) rm -rf "$W";; esac
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB4800 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

#!/bin/bash
# FB5800 runner (critical t99b: ERP-ORDER-HOLD-CHECKS; sheet test-sheets/FB5800, ids FB5800-FB5855), identity gate ON:
# run.sh <app tree> <out dir> [A..F|all|A,C,...]
# A (6, FB5800-FB5805) the order lock on hold; B (5, FB5810-FB5814) the rollback check on hold; C (5, FB5820-FB5824) invoice, production,
# new parts and review on hold; D (4, FB5830-FB5833) what stays editable, old held orders; E (4, FB5840-FB5843) a hold set by a plain save,
# old cancelled orders on hold; F (6, FB5850-FB5855) together with t98 (old copies) and t102 (cost sheet).
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only in its own unshare -m -n
# sandbox, secret folders hidden, see launch.sh). First port: FB5800_PORT (default 19200; each section uses the next one). Full detail:
# <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D E F";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB5800_PORT:-19200}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A|F) EXP=6;; B|C) EXP=5;; D|E) EXP=4;; *) echo "unknown section $S"; exit 2;; esac
  P=$((P + 1))
  GATE=on PHASES=1 bash "$HERE/launch.sh" "$TREE" $P "$HERE/api.mjs" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
  W=$(sed -n 's/^throwaway folder: //p' "$OUT/full-$S.log"); case "$W" in "$TMPDIR"/fb5800-*) rm -rf "$W";; esac
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB5800 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

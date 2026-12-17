#!/bin/bash
# FB4900 runner (R49 ERP-DELIVERY-OVERRIDE, sheet test-sheets/FB4900, ids FB4900-FB4974): run.sh <app tree> <out dir> [A..H|all|A,C,...]
# A (4 checks FB4900-FB4903) keeper delivers from the hub stock under the finance delegation, partial and full; B (6, FB4910-FB4915) its
# refusals (more than stock, more than the order needs, roles, switch off, repeat press, bad requests / hold); C (3, FB4920-FB4922)
# receive and deliver in one step; D (5, FB4930-FB4934) its refusals and all-or-nothing; E (4, FB4940-FB4943) the delivery note;
# F (4, FB4950-FB4953) the normal finance path unchanged; G (4, FB4960-FB4963) the Settings switch; H (5, FB4970-FB4974) twin orders:
# keeper path = normal path in status, line counts, stock, Finance Position, Account Status and AR; U (14, FB4980-FB4993) the screens in a
# headless browser (needs the built dist/ in the tree; ui.py): both buttons, the dialog, the note download, Arabic, the Settings switch.
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only, secret folders hidden, see
# launch.sh). First port: FB4900_PORT (default 13800; each section uses the next one). Full detail: <out dir>/full-<section>.log; prints
# only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D E F G H U";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB4900_PORT:-13800}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A|E|F|G) EXP=4;; B) EXP=6;; C) EXP=3;; D|H) EXP=5;; U) EXP=14;; *) echo "unknown section $S"; exit 2;; esac
  P=$((P + 1))
  if [ "$S" = U ]; then
    WITH_DIST=1 PY=${PY:-/home/qlean/pw/venv/bin/python} bash "$HERE/launch.sh" "$TREE" $P "$HERE/ui.py" "$S" > "$OUT/full-$S.log" 2>&1
  else
    bash "$HERE/launch.sh" "$TREE" $P "$HERE/api.mjs" "$S" > "$OUT/full-$S.log" 2>&1
  fi
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
  W=$(sed -n 's/^throwaway folder: //p' "$OUT/full-$S.log"); case "$W" in "$TMPDIR"/fb4900-*) rm -rf "$W";; esac
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB4900 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

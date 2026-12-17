#!/bin/bash
# FB5200 runner (R50 inventory opening balance + admin switches of the opening tabs; sheet FB5200.md, ids FB5200-FB5299):
# run.sh <app tree> <out dir> [A..H,V,P,U|all|A,C,...]
# A (6) add a new part; B (5) add to an existing part; C (6) validation refusals; D (6) roles and group roles; E (7) edit / remove
# before use, lock after stock moved, plain Inventory save cannot write opening lines; F (5) opening stock taken by Technical Review
# (stock take) and the lock after use; G (5) stock value / no money / no customer-supplier effect; H (5) close / reopen by the admin;
# V (7) the two Settings switches (show finance / inventory opening tab); P (5) persistence across server restarts; U (9, ids FB5295-FB5299 and FB5275-FB5278) the screens
# in a headless browser (needs the built dist/ in the tree; ui.py).
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only, secret folders hidden, see
# launch.sh). First port: FB5200_PORT (default 17200; each section uses the next one). Full detail: <out dir>/full-<section>.log;
# prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D E F G H V P U";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB5200_PORT:-17200}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A|C|D) EXP=6;; B|F|G|H|P) EXP=5;; E|V) EXP=7;; U) EXP=9;; *) echo "unknown section $S"; exit 2;; esac
  P=$((P + 1))
  if [ "$S" = U ]; then
    WITH_DIST=1 PY=${PY:-/home/qlean/pw/venv/bin/python} bash "$HERE/launch.sh" "$TREE" $P "$HERE/ui.py" "$S" > "$OUT/full-$S.log" 2>&1
  else
    bash "$HERE/launch.sh" "$TREE" $P "$HERE/api.mjs" "$S" > "$OUT/full-$S.log" 2>&1
  fi
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
  W=$(sed -n 's/^throwaway folder: //p' "$OUT/full-$S.log"); case "$W" in "$TMPDIR"/fb5200-*) rm -rf "$W";; esac
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB5200 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

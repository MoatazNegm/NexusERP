#!/bin/bash
# FB5700 runner (t100: stock per supplier, server side; sheet test-sheets/FB5700, ids FB5700-FB5741), identity gate ON:
# run.sh <app tree> <out dir> [A..E|U|all|A,C,...]
# A (8, FB5700-FB5707) opening balance; B (6, FB5710-FB5715) Add item, row edit, adjust; C (9, FB5720-FB5728) stock moved by orders, order saves;
# D (2, FB5730-FB5731) forged fields on the order routes; E (2, FB5740-FB5741) old records and a server restart;
# U (6, FB5750-FB5755) the screens in Chromium (needs a built dist/ in <app tree>, playwright in PY, CHROME), identity gate off in its copy.
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only in its own unshare -m -n
# sandbox, secret folders hidden, see launch.sh). First port: FB5700_PORT (default 19100; each section uses the next one). Full detail:
# <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D E U";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB5700_PORT:-19100}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A) EXP=8;; B) EXP=6;; C) EXP=9;; D|E) EXP=2;; U) EXP=6;; *) echo "unknown section $S"; exit 2;; esac
  case "$S" in E) PH=2;; *) PH=1;; esac
  P=$((P + 1))
  if [ "$S" = U ]; then
    GATE=off WITH_DIST=1 PY=${PY:-/home/qlean/pw/venv/bin/python} bash "$HERE/launch.sh" "$TREE" $P "$HERE/ui.py" "$S" > "$OUT/full-$S.log" 2>&1
  else
    GATE=on PHASES=$PH bash "$HERE/launch.sh" "$TREE" $P "$HERE/api.mjs" "$S" > "$OUT/full-$S.log" 2>&1
  fi
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
  W=$(sed -n 's/^throwaway folder: //p' "$OUT/full-$S.log"); case "$W" in "$TMPDIR"/fb5700-*) rm -rf "$W";; esac
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB5700 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

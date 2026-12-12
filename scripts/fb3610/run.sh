#!/bin/bash
# FB3610 runner (round 1330 critical batch): run.sh <app tree> <out dir> [A|B|C|D|all]
# Sections: A customer create gate (API), B PO document / award percent (screen + API), C Finance Operations cards on bought parts
# (screen + AP API), D upload types and serving (API). Each section runs on its own fresh private server (made-up data, Turso / Dropbox
# / mail off, loopback only, secret folders hidden). Full detail goes to <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}; PY=${PY:-/home/qlean/pw/venv/bin/python}
mkdir -p "$OUT"; export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE PY
case "$SEC" in all) LIST="A B C D";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=$((9100 + RANDOM % 400))
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A|D) SCR=api.mjs;; B) SCR="api.mjs ui.py";; C) SCR=ui.py;; *) echo "unknown section $S"; exit 2;; esac
  for X in $SCR; do P=$((P + 1)); bash "$HERE/launch.sh" "$TREE" $P "$HERE/$X" "$S" >> "$OUT/full-$S.log" 2>&1; done
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB3610 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

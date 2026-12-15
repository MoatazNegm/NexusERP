#!/bin/bash
# FB4500 runner (non-critical batch 1347): run.sh <app tree> <out dir> [A|B|...|all]
# Every section runs on its own fresh private server (made-up data seed.mjs, Turso / Dropbox / mail off, loopback only, secret folders
# hidden). Full detail goes to <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}; PY=${PY:-/home/qlean/pw/venv/bin/python}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE PY OUT
ALL="A C U W"
case "$SEC" in all) LIST="$ALL";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=$((9100 + RANDOM % 300))
: > "$OUT/summary.txt"
for S in $LIST; do
  X="$HERE/api$S.mjs"; [ -f "$X" ] || X="$HERE/ui$S.py"; [ -f "$X" ] || { echo "unknown section $S"; exit 2; }
  P=$((P + 1))
  bash "$HERE/launch.sh" "$TREE" $P "$X" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB4500 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

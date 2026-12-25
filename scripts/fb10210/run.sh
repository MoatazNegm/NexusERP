#!/bin/bash
# FB10210 runner (critical t158; sheet test-sheets/FB10210, ids FB10210-FB10215): run.sh <app tree> <out dir>
# One fresh private server (launch.sh). Port: FB10210_PORT (default 18990). Full detail: <out dir>/full.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
bash "$HERE/launch.sh" "$TREE" ${FB10210_PORT:-18990} > "$OUT/full.log" 2>&1
grep -E '^(PASS|FAIL) FB' "$OUT/full.log" > "$OUT/summary.txt"
GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/summary.txt")
[ "$GOT" -lt 6 ] && for i in $(seq $((GOT + 1)) 6); do echo "FAIL check-missing-$i (stopped before it printed)" >> "$OUT/summary.txt"; done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB10210: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ]

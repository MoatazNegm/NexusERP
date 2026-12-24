#!/bin/bash
# FB5600 runner (critical t98: ERP-ORDER-STALE-SAVE; sheet test-sheets/FB5600, ids FB5600-FB5661), identity gate ON:
# run.sh <app tree> <out dir> [A..F|U|all|A,C,...]
# A (6, FB5600-FB5605) the whole order save: old copy refused, save after a refresh; B (6, FB5610-FB5615) lines added, changed, removed;
# C (4, FB5620-FB5623) old orders and callers without recordRev; D (5, FB5630-FB5634) refusal order, order actions, saves at the same
# time; E (6, FB5640-FB5645) API key, sandbox and a server restart; F (4, FB5650-FB5653) requests without a body;
# U (2, FB5660-FB5661) the refusal on the order screen in Chromium (needs a built dist/ in <app tree>, playwright in PY, CHROME), identity gate
# off in its copy.
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only in its own unshare -m -n
# sandbox, secret folders hidden, see launch.sh). First port: FB5600_PORT (default 19000; each section uses the next one). Full detail:
# <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D E F U";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB5600_PORT:-19000}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A|B|E) EXP=6;; C|F) EXP=4;; U) EXP=2;; D) EXP=5;; *) echo "unknown section $S"; exit 2;; esac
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
  W=$(sed -n 's/^throwaway folder: //p' "$OUT/full-$S.log"); case "$W" in "$TMPDIR"/fb5600-*) rm -rf "$W";; esac
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB5600 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

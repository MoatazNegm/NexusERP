#!/bin/bash
# FB5400 runner (critical C9: ERP-INV-WRITE-NOROLEGATE, V-R50 N8; sheet test-sheets/FB5400, ids FB5400-FB5485), identity gate ON
# (section G: OFF): run.sh <app tree> <out dir> [A..I|all|A,C,...]
# A (8, FB5400-FB5407) stock adjust refused for roles outside the Inventory screen; B (7, FB5410-FB5416) row edit (PUT) refused;
# C (6, FB5420-FB5425) Add item (POST) and delete refused; D (7, FB5430-FB5436) keeper, admin and management still write, reads unchanged;
# E (6, FB5440-FB5445) Settings mapping of the Inventory screen and group roles; F (6, FB5450-FB5455) R50 opening balance and order
# receipts untouched; G (5, FB5460-FB5464) identity gate OFF (x-user); H (5, FB5470-FB5474) API-key sign-in; I (6, FB5480-FB5485)
# persistence after a server restart.
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only in its own unshare -m -n
# sandbox, secret folders hidden, see launch.sh). First port: FB5400_PORT (default 18800; each section uses the next one). Full detail:
# <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D E F G H I";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB5400_PORT:-18800}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A) EXP=8;; B|D) EXP=7;; C|E|F|I) EXP=6;; G|H) EXP=5;; *) echo "unknown section $S"; exit 2;; esac
  case "$S" in I) PH=2;; *) PH=1;; esac
  case "$S" in G) GT=off;; *) GT=on;; esac
  P=$((P + 1))
  GATE=$GT PHASES=$PH bash "$HERE/launch.sh" "$TREE" $P "$HERE/api.mjs" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
  W=$(sed -n 's/^throwaway folder: //p' "$OUT/full-$S.log"); case "$W" in "$TMPDIR"/fb5400-*) rm -rf "$W";; esac
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB5400 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

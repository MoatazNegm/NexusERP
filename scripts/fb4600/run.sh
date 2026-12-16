#!/bin/bash
# FB4600 runner (ERP-CARD-SUPPAP-OUTSRC + ERP-CARD-SUPPAP-OWNSTOCK, sheet test-sheets/FB4600, ids FB4600-FB4609): run.sh <app tree> <out dir> [A|B|C|all]
# Section A (uiCard.py, seed variant s, 4 checks FB4600 FB4602 FB4603 FB4604): the real Finance Operations screen in headless Chromium:
#   order cards 'Supp. AP' / 'Cost w/o supplier', Balanced marks, the expanded order equation, orders summary Variance, the 'Committed
#   Supplier AP' card (value, formula, description EN / AR) and its filter, Ledger AP card and 'Costs without a supplier payable'.
# Section B (uiCard.py, seed variant s + seedB.mjs older data, 1 check FB4601): a partly paid supplier-less part and a partly paid supplier part.
# Section C (uiCard.py, seed variant s, 5 checks FB4605-FB4609): own-stock parts are a cost, not Supp. AP: own-stock only orders, own stock +
#   supplier part on one order, partly reserved stock rows, every card = its /api/v1/ap row and KPI 4,970.40, Arabic / own-stock texts.
# First port: FB4600_PORT (default 6400; each section uses the next one).
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only, secret folders hidden, see
# launch.sh). Full detail goes to <out dir>/full-<section>.log; prints only the summary. Needs PY (playwright venv) and CHROME (defaults).
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}; PY=${PY:-/home/qlean/pw/venv/bin/python}; export PY
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB4600_PORT:-6400}
: > "$OUT/summary.txt"
for S in $LIST; do
  PS=""
  case "$S" in A|C) ;; B) PS=seedB.mjs;; *) echo "unknown section $S"; exit 2;; esac
  P=$((P + 1))
  POST_SEED=$PS SEED_VARIANT=s bash "$HERE/launch.sh" "$TREE" $P "$HERE/uiCard.py" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  case "$S" in A) EXP=4;; B) EXP=1;; C) EXP=5;; esac; GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB4600 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

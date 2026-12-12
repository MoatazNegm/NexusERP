#!/bin/bash
# FB3710 runner (round 1334 critical batch, sheet FB3701-FB3730): run.sh <app tree> <out dir> [A|B|C|all]
# Section A (server, 13 checks, ERP-MFG-COMPLETE-UNBOUGHT-PARTS): parts never bought (NEW, PENDING_OFFER with no supplier, RFP_SENT,
#   AWARDED) and CANCELLED parts keep their status when production completes (register-manufacturing, finish-production, parts added
#   later, trading lines moving to the hub); no AP / supplier ledger / payment allocation / input VAT / report cost for them; log line.
# Section B (server, 11 checks, ERP-MFG-RELEASE-PO-AP-DROP): releasing the unused units of a bought PO lot to stock keeps the whole PO in
#   the AP, supplier ledger and statement and the supplier payment PO list; stock, consumption and order cost as before; shared functions.
# Section C (3 checks, older stored data): the read-only report /home/erp/runners/fb3700/report-stale-manufactured.mjs on a COPY of the
#   private data, its guards, and no data repair by the fix.
# Every section runs on its own fresh private server (made-up data seed.mjs, Turso / Dropbox / mail off, loopback only, secret folders
# hidden). Full detail goes to <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=$((9500 + RANDOM % 400))
: > "$OUT/summary.txt"
for S in $LIST; do
  V=""
  case "$S" in A) X=apiA.mjs;; B) X=apiB.mjs;; C) X=apiC.mjs; V=stale;; *) echo "unknown section $S"; exit 2;; esac
  P=$((P + 1))
  SEED_VARIANT=$V bash "$HERE/launch.sh" "$TREE" $P "$HERE/$X" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB3710 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

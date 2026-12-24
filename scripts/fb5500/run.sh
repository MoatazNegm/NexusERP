#!/bin/bash
# FB5500 runner (critical t99: ERP-ORDER-STATUS-ROLES; sheet test-sheets/FB5500, ids FB5500-FB5599), identity gate ON:
# run.sh <app tree> <out dir> [A..J|all|A,C,...]
# A (7, FB5500-FB5506) a plain save of another status refused per role; B (5, FB5510-FB5514) the saves that stay allowed; C (5, FB5520-FB5524)
# the create; D (6, FB5530-FB5535) hold and release, server-owned fields, roles through a group; E (7, FB5540-FB5546) role checks of the
# other order actions, Settings mapping; F (6, FB5550-FB5555) actions refused from a wrong status; G (8, FB5560-FB5567) the whole workflow
# from LOGGED to FULFILLED, each step by the role of its screen; H (4, FB5570-FB5573) API key and persistence after a server restart;
# I (10, FB5580-FB5589) finish of a technical review that is still open; J (10, FB5590-FB5599) the same from the hub, production and invoice.
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only in its own unshare -m -n
# sandbox, secret folders hidden, see launch.sh). First port: FB5500_PORT (default 18900; each section uses the next one). Full detail:
# <out dir>/full-<section>.log; prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D E F G H I J";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB5500_PORT:-18900}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A|E) EXP=7;; B|C) EXP=5;; D|F) EXP=6;; G) EXP=8;; H) EXP=4;; I|J) EXP=10;; *) echo "unknown section $S"; exit 2;; esac
  case "$S" in H) PH=2;; *) PH=1;; esac
  P=$((P + 1))
  GATE=on PHASES=$PH bash "$HERE/launch.sh" "$TREE" $P "$HERE/api.mjs" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
  W=$(sed -n 's/^throwaway folder: //p' "$OUT/full-$S.log"); case "$W" in "$TMPDIR"/fb5500-*) rm -rf "$W";; esac
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB5500 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

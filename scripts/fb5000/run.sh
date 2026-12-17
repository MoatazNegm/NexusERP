#!/bin/bash
# FB5000 runner (critical C5: ERP-SETTINGS-ANY-ROLE; sheet test-sheets/FB5000, ids FB5000-FB5071), identity gate ON:
# run.sh <app tree> <out dir> [A..H|all|A,C,...]
# A (7 checks FB5000-FB5006) every non-admin role refused on every Settings key; B (4, FB5010-FB5013) no escalation through roleMappings;
# C (4, FB5020-FB5023) admin still saves, admin mapping change takes effect, no session 401; D (5, FB5030-FB5034) no second record / create
# by PUT / path variants; E (6, FB5040-FB5045, empty settings) first-login bootstrap by POST; F (3, FB5050-FB5052, empty settings) bootstrap
# by PUT; G (6, FB5060-FB5065) users / groups / mail / AI checks unchanged; H (2, FB5070-FB5071) the keeper cannot switch the delivery override.
# C6 (ERP-MODULES-ANY-ROLE, V-CRIT5 N1 / N2): I (7, FB5080-FB5086) every non-admin role refused on the modules record; J (7, FB5090-FB5096)
# other modules write paths, texts, reads; K (6, FB5100-FB5105) admin saves modules; L (6, FB5110-FB5115, empty) modules first-login bootstrap;
# M (6, FB5120-FB5125, empty) N1 blank / other body id; N (7, FB5130-FB5136, empty) N2 bare bootstrap record, usable system; Q (3, FB5140-FB5142,
# empty) admin bootstrap keeps its body; O (7, FB5150-FB5156) other app-wide configuration writes (API keys, users, restore, CnP accounts).
# Every section runs on its own fresh private server (made-up data, Turso / Dropbox / mail off, loopback only, secret folders hidden, see
# launch.sh). First port: FB5000_PORT (default 14300; each section uses the next one). Full detail: <out dir>/full-<section>.log; prints
# only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; SEC=${3:-all}
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
case "$SEC" in all) LIST="A B C D E F G H I J K L M N Q O";; *) LIST=$(echo "$SEC" | tr ',' ' ');; esac
P=${FB5000_PORT:-14300}
: > "$OUT/summary.txt"
for S in $LIST; do
  case "$S" in A) EXP=7;; B|C) EXP=4;; D) EXP=5;; E|G) EXP=6;; F) EXP=3;; H) EXP=2;; I|J|N|O) EXP=7;; K|L|M) EXP=6;; Q) EXP=3;; *) echo "unknown section $S"; exit 2;; esac
  case "$S" in E|F|L|M|N|Q) SV=empty;; *) SV=;; esac
  P=$((P + 1))
  SEED_VARIANT=$SV bash "$HERE/launch.sh" "$TREE" $P "$HERE/api.mjs" "$S" > "$OUT/full-$S.log" 2>&1
  grep -E '^(PASS|FAIL) FB' "$OUT/full-$S.log" >> "$OUT/summary.txt"
  GOT=$(grep -c -E '^(PASS|FAIL) FB' "$OUT/full-$S.log")
  [ "$GOT" -lt "$EXP" ] && for i in $(seq $((GOT + 1)) $EXP); do echo "FAIL section-$S-check-missing (crashed before it printed)" >> "$OUT/summary.txt"; done
  W=$(sed -n 's/^throwaway folder: //p' "$OUT/full-$S.log"); case "$W" in "$TMPDIR"/fb5000-*) rm -rf "$W";; esac
done
N=$(grep -c '^PASS' "$OUT/summary.txt"); M=$(grep -c -E '^(PASS|FAIL)' "$OUT/summary.txt")
echo "FB5000 $SEC: $N of $M steps passed"
grep '^FAIL' "$OUT/summary.txt" | awk '{print "  failed: " $2}'
[ "$N" = "$M" ] && [ "$M" -gt 0 ]

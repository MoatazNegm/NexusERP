#!/bin/bash
# FB13700 runner (t224 follow-ups: tax percent of a line, VAT owed = the invoices, invoices on a contract, older orders; ids FB13700-FB13708), identity gate ON:
# run.sh <app tree> <out dir>. One fresh private server (made-up data, Turso / Dropbox / mail off, loopback only, see launch.sh); prints only the summary.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); TREE=$(cd "${1:?app tree}" && pwd); OUT=${2:?out dir}; EXP=9
NODE=${NODE:-/root/.nvm/versions/node/v20.20.2/bin/node}
mkdir -p "$OUT"; OUT=$(cd "$OUT" && pwd); export TMPDIR=${TMPDIR:-$OUT}; [ -d "$TMPDIR" ] || mkdir -p "$TMPDIR"; export NODE
GATE=on bash "$HERE/launch.sh" "$TREE" "${FB13700_PORT:-19370}" "$HERE/api.mjs" > "$OUT/full.log" 2>&1
W=$(sed -n 's/^throwaway folder: //p' "$OUT/full.log"); case "$W" in "$TMPDIR"/fb13700-*) rm -rf "$W";; esac
N=$(grep -c '^PASS FB' "$OUT/full.log")
echo "FB13700 all: $N of $EXP steps passed"; grep '^FAIL FB' "$OUT/full.log" | cut -c1-500
[ "$N" = "$EXP" ]

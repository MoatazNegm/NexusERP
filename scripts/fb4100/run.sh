#!/bin/bash
# fb4100: non-critical screen/text batch (FB4100-FB4169). usage: run.sh <built app tree> <out dir> [sections, e.g. ABCDEFG]
# prints only "N of M steps passed" and the failing step ids; detail in <out dir>/log.txt
HERE=$(dirname "$(readlink -f "$0")")
mkdir -p "$2"; OUT=$(readlink -f "$2")
"$HERE/ns.sh" "$1" "$OUT" /home/qlean/pw/venv/bin/python -I -B "$HERE/check.py" "$(readlink -f "$1")" "$OUT" "${3:-ABCDEFG}" > "$OUT/log.txt" 2>&1
grep -E '^(SUMMARY|FAILED)' "$OUT/log.txt" || { echo "runner error:"; tail -5 "$OUT/log.txt" | cut -c1-200; }

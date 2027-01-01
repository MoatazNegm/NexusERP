#!/bin/bash
# bash run.sh <tree with node_modules> [filter]: FB13280, 3 private no-network servers at a time, secret folders hidden, made-up data. live.mjs: 1557 cases (what must not change), edits.mjs: 618 cases (what must go on working)
d=$(cd "$(dirname "$0")" && pwd); t=$(cd "$1" && pwd); o=$(mktemp -d); export d t f="${2:-.}"
for k in 0 1 2; do CH=$k/3 P=$((5760+k)) nice -n 10 unshare -m -n --propagation private bash -c 'for s in /root/.erp-keys /home/erp /secrets /run/secrets; do [ -d $s ] && mount -t tmpfs none $s; done; ip link set lo up; node "$d/live.mjs" "$t" $P "$f"; exec node "$d/edits.mjs" "$t" $P "$f"' > $o/$k 2>&1 & done; wait
grep -h "^BAD .*: " $o/* | cut -c1-260; grep -h "passed$" $o/* | awk -v all="$2" '{p+=$1;n+=$3} END{print "FB13280: " p+0 " of " n+0 " cases passed"; exit !(n && p==n && (all!="" || n==2175))}'; r=$?; rm -f $o/[0-2]; rmdir $o; exit $r

#!/bin/bash
# bash run.sh <tree with node_modules> : FB13120, private no-network servers (4 parts side by side), secret folders hidden, made-up data. live.mjs: 195 cases, orders.mjs: 256 cases
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd); out=$(mktemp -d)
for f in live orders; do
for k in 0 1 2 3; do CH=$k/4 timeout 1800 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; exec node "$0" "$1" 5513' "$H/$f.mjs" "$src" > "$out/$f$k" 2>&1 & done; wait
done
cat "$out"/*; cat "$out"/* | awk '/cases passed/{a+=$1; b+=$3} END{print "FB13120: " a+0 " of " b+0 " cases passed"}'; rm -rf "$out"

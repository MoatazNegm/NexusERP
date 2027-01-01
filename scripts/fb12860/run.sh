#!/bin/bash
# bash run.sh <tree with node_modules> [section letters]: FB12860-FB12864, private no-network server, secret folders hidden, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd); W=$(mktemp -d "${TMPDIR:-/tmp}/fb12860-XXXXXX")
timeout 240 unshare -m -n --propagation private bash -c 'for d in /root/.erp-keys /home/erp /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; cd "$0"; export PYTHONPATH="$0/../fb7800"; exec python3 -B -c "import sys,runpy; import h; h.DEFSRC=sys.argv[1]; sys.argv=sys.argv[2:]; runpy.run_path(sys.argv[0],run_name=\"__main__\")" "$1" check.py "$2" "$3"' "$H" "$src" "$W" "$2" </dev/null
rc=$?; rm -rf "$W"; exit $rc

#!/bin/bash
# bash run.sh <tree with node_modules> : FB13580-FB13587, private no-network server, secret folders hidden, made-up data
H=$(cd "$(dirname "$0")" && pwd); src=$(cd "$1" && pwd); scr="$H/check.py"; set --
W=$(mktemp -d "${TMPDIR:-/tmp}/fb13580-XXXXXX")
timeout 240 unshare -m -n --propagation private bash -c 'for d in /home/erp/secrets /root/.erp-keys /secrets /run/secrets; do [ -d $d ] && mount -t tmpfs none $d; done; ip link set lo up; cd "$0"; export SRC="$1"; W="$2"; scr="$3"; shift 3; python3 -B -c "import sys,runpy; import h; h.DEFSRC=sys.argv[1]; sys.argv=sys.argv[2:]; runpy.run_path(sys.argv[0],run_name=\"__main__\")" "$SRC" "$scr" "$W" "$@"' "$H" "$src" "$W" "$scr" "$@" </dev/null

#!/bin/bash
# Run the app's self-test (blank data, save an entry, export a worklog, load the
# screens) and print PASS or FAIL.   bash linux/selftest.sh "/path/to/Emerge Worklog"
# Uses a virtual screen (xvfb-run) when there's no real one.
set -uo pipefail
BIN="$1"
TMP="$(mktemp -d)"
RESULT="$TMP/result.json"
RUN=()
if [ -z "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] && command -v xvfb-run >/dev/null; then
    RUN=(xvfb-run -a -s "-screen 0 1600x1000x24")
fi
EMERGE_WORKLOG_DATA="$TMP/data" WORKLOG_SELFTEST="$RESULT" timeout 360 "${RUN[@]}" "$BIN" > "$TMP/out.txt" 2>&1
CODE=$?
if [ ! -f "$RESULT" ]; then
    echo "self-test: FAIL (the app didn't finish; exit code $CODE)"
    tail -n 25 "$TMP/out.txt"
    [ -f "$TMP/data/error.log" ] && tail -n 25 "$TMP/data/error.log"
    rm -rf "$TMP"; exit 1
fi
cat "$RESULT"; echo
python3 - "$RESULT" <<'EOF'
import json, sys
r = json.load(open(sys.argv[1]))
ok = r.get("saved") and r.get("export_ok") and r.get("ui_loaded") and not r.get("error")
print("self-test:", "PASS" if ok else "FAIL")
sys.exit(0 if ok else 1)
EOF
CODE=$?
rm -rf "$TMP"
exit $CODE

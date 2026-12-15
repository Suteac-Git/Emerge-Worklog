#!/bin/bash
# Build "Emerge Worklog.app" for the kind of Mac it runs on (Apple chip, or
# Intel), test it, and zip it. Runs on a Mac: GitHub's Mac machines run it for every release
# (.github/workflows/mac.yml), or run it yourself:  bash build_mac.sh
set -euo pipefail
cd "$(dirname "$0")"
PY="${PYTHON:-python3}"

"$PY" -m pip install --disable-pip-version-check --quiet -r requirements.txt

rm -rf build-mac release-mac "Emerge Worklog.spec"
# Never bundle personal defaults into a shared build.
"$PY" -m PyInstaller --noconfirm --clean --windowed --onedir --name "Emerge Worklog" \
    --icon "worklog/assets/icon.png" \
    --osx-bundle-identifier "com.emergeconsulting.worklog" \
    --add-data "ui:ui" \
    --add-data "worklog/assets/template.xlsx:worklog/assets" \
    --distpath release-mac --workpath build-mac main.py
rm -rf build-mac "Emerge Worklog.spec"

APP="release-mac/Emerge Worklog.app"
# Apple chip and Intel Macs each need their own build (built on that kind of Mac).
if [ "$(uname -m)" = "arm64" ]; then ZIP="Emerge-Worklog-Mac.zip"; else ZIP="Emerge-Worklog-Mac-Intel.zip"; fi

# The text macOS shows when it asks to let the app use a folder. Editing
# Info.plist breaks the signature PyInstaller made, so sign again (ad hoc).
PLIST="$APP/Contents/Info.plist"
plutil -replace NSDocumentsFolderUsageDescription -string \
    "Emerge Worklog saves your exported worklogs in your Documents folder (Documents/Worklogs)." "$PLIST"
plutil -replace NSDesktopFolderUsageDescription -string \
    "Emerge Worklog saves or opens worklogs on your Desktop when you choose a folder there." "$PLIST"
plutil -replace NSDownloadsFolderUsageDescription -string \
    "Emerge Worklog opens worklogs and settings files you import from Downloads." "$PLIST"
codesign --force --deep --sign - "$APP"
if find "$APP" -name "defaults.local.json" | grep -q .; then
    echo "Build contains personal defaults. Not safe to share." >&2; exit 1
fi

# Self-test: blank data, save an entry, export a worklog, load the screens.
TMP="$(mktemp -d)"
RESULT="$TMP/result.json"
EMERGE_WORKLOG_DATA="$TMP/data" WORKLOG_SELFTEST="$RESULT" "$APP/Contents/MacOS/Emerge Worklog" &
PID=$!
for _ in $(seq 1 360); do   # up to 6 minutes: slow Intel VMs
    kill -0 "$PID" 2>/dev/null || break
    sleep 1
done
kill "$PID" 2>/dev/null || true
if [ ! -f "$RESULT" ]; then
    echo "self-test: no result" >&2
    [ -f "$TMP/data/error.log" ] && tail -n 20 "$TMP/data/error.log" >&2
    exit 1
fi
cat "$RESULT"
"$PY" - "$RESULT" <<'EOF'
import json, sys
r = json.load(open(sys.argv[1]))
ok = r.get("saved") and r.get("export_ok") and r.get("ui_loaded") and not r.get("error")
print("self-test:", "PASS" if ok else "FAIL")
sys.exit(0 if ok else 1)
EOF
rm -rf "$TMP"

# Stop here if the app's signature is broken, rather than shipping an app
# that macOS would call "damaged".
codesign --verify --deep --strict --verbose=2 "$APP"

# ditto keeps the app's signature intact (plain zip can break it).
ditto -c -k --keepParent "$APP" "release-mac/$ZIP"
echo "Built: release-mac/$ZIP"

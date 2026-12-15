You're taking over development of **Emerge Worklog**, a small desktop app for Emerge Consulting Group staff. Read this whole brief, then read `CLAUDE.md` in the repo before changing anything.

## The repo
- Work in **`Suteac-Git/Emerge-Worklog`** (GitHub), branch **`claude/review-and-mac-fixes`**. `main` there is still the original code; the branch holds all the new work and is not merged yet. Ask before merging or opening a PR.
- The original public repo is `Chris-Emerge/emerge-worklog`. The project will be **transferred back to the Chris-Emerge account later**. README release links deliberately still point at Chris-Emerge.
- **Do not publish GitHub releases** from the Suteac copy. Trial builds (zip artifacts, no release) are fine.

## ⛔ Hard rule: the Excel output is frozen
The CEO wants the monthly worklog in one exact Excel layout. **Change nothing about the exported .xlsx unless the maintainer explicitly asks for that specific change**: cells, formulas, formats, fonts, borders, widths, heights, merges, print setup, file name pattern (`Work Log <First> <Last> <Month> <Year>.xlsx`), or `worklog/assets/template.xlsx`.
- The frozen files are `worklog/export.py`, `worklog/assets/template.xlsx`, `tools/make_template.py`, and the parts of `worklog/core.py` the export uses (layout, compute_month, export_filename, rounding).
- `tests/test_excel_lock.py` compares full exports and the template against `tests/excel_snapshot.json`, plus the template's sha256. If it fails, **undo your change; don't re-record the snapshot**. Re-record (`UPDATE_EXCEL_SNAPSHOT=1 python -m unittest tests.test_excel_lock`) only after an explicit request.
- openpyxl is pinned to 3.1.x. Upgrading it counts as an Excel change.
- Everything else is fair game: UI, import, settings, builds, platform support. The maintainer wants it to be an excellent app.

## What the app does
Staff log school visits each day: school, depart and arrive times, return trip, travel, miles and activities. They export the month as the CEO's Excel worklog with live formulas. Data stays on each person's computer as JSON, in `%APPDATA%\Emerge Worklog` (Windows), `~/Library/Application Support/Emerge Worklog` (Mac) or `~/.local/share/Emerge Worklog` (Linux). `EMERGE_WORKLOG_DATA` overrides the folder, which tests use.

**Stack:** Python 3.12 + pywebview (WKWebView on Mac, WebView2 on Windows, Qt WebEngine on Linux) showing `ui/`. That's plain HTML/CSS/JS with no build step, plus openpyxl, packaged with PyInstaller.
- Windows: one `.exe`.
- Mac: `.app` in a zip, ad-hoc signed. Two builds: `Emerge-Worklog-Mac.zip` for Apple chips, `Emerge-Worklog-Mac-Intel.zip` for Intel.
- Ubuntu: tarball + `install.sh`.

**Layout:**
- `main.py`: entry point, one-copy lock, self-test mode (`WORKLOG_SELFTEST`), friendly startup errors.
- `worklog/core.py`: business rules. Times are minutes after midnight, rounded to the quarter hour; miles round **up**; `"N/A"` means no travel. Also row warnings, month totals that mirror the sheet's formulas, and `recent_patterns`.
- `worklog/api.py`: everything the JS calls (`window.pywebview.api.*`). Returns `{"error": msg}`, never raises.
- `worklog/storage.py`: atomic saves with `.bak` fallback, per-kind backups, `InstanceLock`, rotating `error.log`.
- `worklog/importer.py`: reads an existing worklog .xlsx back in.
- `worklog/settings_io.py`: settings validation, import and export.
- `ui/app.js` (all screens, one large file), `ui/styles.css` (all colours are CSS variables; there's a dark-mode block), `ui/index.html`.
- `tests/`: unittest; `tests/fixture.py` holds anonymized data. **Never commit real names, schools, mileage or exported worklogs.**

## Done so far (Dec 2026)
**Pass 1 (review and safety):**
- Single-instance lock.
- Crash-safe saves (copy to .bak, fsync, atomic replace, load falls back to .bak).
- Export-folder permission check with per-OS steps (Mac Documents access, Windows Controlled Folder Access).
- Excel lock test.
- CI: `tests.yml` on Windows, Mac and Ubuntu for every push. `release.ps1` runs the tests first.
- Mac: select styling, ⌘S hint, `-webkit-` prefixes.
- README fixes.

**Pass 2 (UX and Mac):**
- **Start from a recent day:** chips on a new entry copy a recent trip's school, times and miles, leaving only activities to type.
- **Typed times** in the time picker (`830`, `4:30p`, Enter moves to the next time).
- **Month calendar strip** on the Month Log.
- **"Discard this entry?"** prompt before throwing away unsaved input.
- **Dark mode** that follows the OS. Sheet Preview stays light, like Excel.
- **Settings shows a simple "Your name" card** when there's one person (the usual case); "Add another person" brings back the People table.
- **Upkeep:** `error.log` rotates at 1 MB; backups are pruned per kind with unique names (Windows' coarse clock used to make quick backups overwrite each other).
- **Mac builds:**
  - Intel Mac build added (`macos-15-intel` runner).
  - Info.plist gets Documents/Desktop/Downloads usage text.
  - The self-test waits up to 180 s for the window. The Intel runner takes about 38 s, which used to fail pywebview's 20 s default.

## Maintainer answers (Dec 15)
- **No Apple Developer account, and there won't be one.** Mac builds stay ad-hoc signed: "Open Anyway" is needed on first launch and after each update, and macOS asks for Documents access again after updates. Self-signing with a stable certificate was proposed and **deferred**; don't do it unless asked.
- **The previous tool was Kiro** (Amazon). It left no files in the repo; CLAUDE.md replaces them.
- **One person per install** in practice.
- **The CEO's Dec 9 report:** "the arrival where field is null", tested on a Mac. It couldn't be reproduced on the current code: replayed headless, every place column (E/G/M/O) fills in. The Dec 9 build had E/O = "Home" and blank miles, which was fixed Dec 10. She'll retry on a fresh build of the current code. She likely can't send the export. If it recurs, find out which column is blank (G = arrived where; O = return arrived where); Sheet Preview flags blank place columns in yellow.

## Still open or ideas
- Import duplicate check (`importer.entry_key`) ignores activities and miles. Left as is by design; revisit if it causes trouble.
- `ui/app.js` is one big file (cosmetic; split by screen only if it helps).
- The CEO-approved reference workbook isn't in the repo, so the `Reference` tests skip. Keep it outside the repo if you have it.
- Nobody has tested the Intel build on a real Intel Mac yet.

## How to work
- `pip install -r requirements.txt`
- Run all tests: `python -m unittest discover -s tests -t .` (about 115 tests, 9 skipped). Also run them with `OPENPYXL_LXML=False`: lxml and ElementTree serialize XML differently, so the lock test compares canonical XML.
- Run the app: `EMERGE_WORKLOG_DATA=/tmp/wl python main.py`. Cloud sessions are headless Linux, so test the UI instead by serving `ui/` with a small HTTP bridge that fakes `window.pywebview.api` against a real `Api`, then drive it with the pre-installed Playwright. Check light and dark mode and a Mac user agent.
- **Mac trial build** (on GitHub's real Macs, with no release): the GitHub GraphQL API is blocked in cloud sessions, so dispatch it over REST:
  `gh api -X POST repos/Suteac-Git/Emerge-Worklog/actions/workflows/mac.yml/dispatches -f ref=<branch> -f 'inputs[tag]=<branch>' -F 'inputs[upload]=false'`
  The zips appear as run artifacts. `linux.yml` works the same way.
- Add a test with every behaviour change. Messages are for non-technical coworkers: plain English that says what to click, no stack traces in the UI.
- Commit to the branch and push; check that the three-OS `tests.yml` run is green.
- Keep `CLAUDE.md` up to date (fixes table, answered questions, lessons).

# CLAUDE.md: Emerge Worklog

Guide for Claude (and anyone else) working on this repo. Read the **Hard rule** first.

---

## ⛔ Hard rule: the spreadsheet is frozen

The CEO wants the monthly worklog in one exact Excel layout. **Do not change anything about the
exported `.xlsx`** unless the maintainer has expressly asked for that specific change. That covers:
cell positions, column order, headings, formulas, number formats, fonts, borders, fills, row heights,
column widths, merges, print setup, the file name pattern (`Work Log <First> <Last> <Month> <Year>.xlsx`),
and `worklog/assets/template.xlsx` itself.

- The files that decide the output are `worklog/export.py`, `worklog/assets/template.xlsx`, and the
  parts of `worklog/core.py` the export uses (`layout`, `compute_month`, `export_filename`, rounding).
- `tests/test_excel_lock.py` enforces this. It compares two full exports and the template, cell by
  cell, against `tests/excel_snapshot.json`, plus the template's exact bytes. If it fails, the
  spreadsheet changed: undo the change, don't update the snapshot.
- Only after an **explicit request** for an Excel change: make it, then re-record with
  `UPDATE_EXCEL_SNAPSHOT=1 python -m unittest tests.test_excel_lock`, and commit the snapshot in the same
  commit, saying what was requested.
- `openpyxl` writes the file, so it is pinned to 3.1.x in `requirements.txt`. Upgrading it counts as
  an Excel change until the lock test passes.

Everything else (UI, import, settings, build scripts, platform support) is fair game.

---

## What the app is

A desktop app for Emerge Consulting Group staff to log school visits each day (school, times, travel,
miles, activities). It exports the month as the CEO's Excel worklog with live formulas. Each person's
data stays on their own computer:

| OS | Data folder |
|---|---|
| Windows | `%APPDATA%\Emerge Worklog` |
| Mac | `~/Library/Application Support/Emerge Worklog` |
| Linux | `~/.local/share/Emerge Worklog` |
| Tests/CI | whatever `EMERGE_WORKLOG_DATA` points to |

**Stack:** Python 3.12 + [pywebview](https://pywebview.flowrl.com/) (native window showing `ui/`, a
plain HTML/CSS/JS app, no build step) + openpyxl. Packaged with PyInstaller: one `.exe` on Windows,
an `.app` zipped on Mac, a tarball + `install.sh` on Ubuntu (it uses Qt there).

## Layout

```
main.py               Entry point: one-copy lock, window, self-test mode, friendly startup errors
worklog/core.py       Business rules: time parsing/rounding (quarter hour), miles (round up),
                      per-row warnings, month totals (mirrors the sheet's formulas)
worklog/api.py        Everything the UI calls (window.pywebview.api.*). Returns {"error": msg} not exceptions
worklog/storage.py    entries.json / settings.json, atomic saves + .bak, backups/, InstanceLock
worklog/export.py     Fills template.xlsx for a month. FROZEN (see above)
worklog/importer.py   Reads an existing worklog .xlsx back in, cell by cell, with plain-English issues
worklog/settings_io.py  Settings validation (single place), export/import (replace or merge)
ui/                   index.html, app.js (all screens), styles.css
tests/                unittest; tests/fixture.py is anonymized data, never real names
build.ps1 / release.ps1     Windows build / publish (run on Windows)
build_mac.sh, build_linux.sh, linux/   Mac and Ubuntu builds (run by GitHub Actions on release)
.github/workflows/    tests.yml (every push, 3 OSes), mac.yml + linux.yml (on release),
                      windows.yml (trial .exe + self-test, run by hand; releases still use release.ps1)
tools/make_template.py  Rebuilds template.xlsx from the approved workbook. FROZEN output; don't run casually
```

## Commands

```bash
pip install -r requirements.txt
python main.py                                      # run the app (WORKLOG_DEBUG=1 for dev tools)
python -m unittest discover -s tests -t . -v        # all tests (Excel/reference ones skip if unavailable)
python -m unittest tests.test_excel_lock            # just the frozen-spreadsheet check
EMERGE_WORKLOG_DATA=/tmp/wl python main.py          # run against a throwaway data folder
```

Builds: `build.ps1` (Windows), `bash build_mac.sh` (on a Mac), `bash build_linux.sh` (Ubuntu). Each one
self-tests the built app (`WORKLOG_SELFTEST`: save an entry, export, check the UI loads). To release, push
your changes, then run `release.ps1 <version>` on Windows. GitHub then builds and attaches the Mac and
Linux versions.

## Conventions

- **Messages are for non-technical coworkers.** Say what happened and what to click, in plain English.
  No stack traces in the UI (they go to `error.log` in the data folder).
- **Never commit personal data:** no real names, schools, mileage or exported worklogs. `defaults.local.json`
  and `*.xlsx` (except the template) are git-ignored. `build_*.sh`/`build.ps1 -Clean` refuse to ship
  personal defaults.
- Times are stored as minutes after midnight (int), rounded to the quarter hour. Miles round **up**.
  Use `"N/A"` (core.NA) for no-travel rows.
- The UI preview and the export must agree: totals come from `core.compute_month`, which mirrors the
  sheet's formulas.
- Add a test with every behaviour change. Use `tests/fixture.py` data.

## Mac notes

- Two Mac builds: `Emerge-Worklog-Mac.zip` for Apple chips (`macos-latest`, arm64) and
  `Emerge-Worklog-Mac-Intel.zip` (`macos-15-intel`). The Intel runner is slow: the window took ~38 s to appear
  in the self-test (Apple chip: ~5 s), which is why the self-test waits so long.
- It's ad-hoc signed, not notarized, so the first launch needs System Settings > Privacy & Security >
  **Open Anyway**. The same is needed after each update, and macOS asks for Documents access again
  because the signature changes with every build.
- If Documents access was declined, export now explains how to allow it (`api._check_folder`).
- WebKit draws form controls differently from Windows/Chromium. Check `ui/styles.css` changes on a Mac
  when you can (the `select.select` rule exists for this). The save shortcut is ⌘S on Mac (`metaKey`).
- Claude cloud sessions run on Linux and can't build or open the Mac app. `mac.yml` → *Run workflow* with tag `main` and
  "Attach" unticked does a trial build + self-test on a real Mac and keeps the zip as an artifact.

---

## Code review: December 2026 (first Claude pass)

The codebase is in good shape: clear separation between rules (`core`), the UI bridge (`api`) and the
export, thorough plain-English validation, undo for imports, and 90+ tests including style-level checks
against the template. Findings, most important first:

### Fixed in this pass

| # | Area | Problem | Fix |
|---|---|---|---|
| 1 | Data safety | Opening the app twice (easy with a slow-starting `.exe`) gave two windows, each holding its own copy of the entries; the last one to save silently erased the other's rows. | One copy at a time: `InstanceLock` in the data folder; a second launch says "already open". |
| 2 | Data safety | Saving moved `entries.json` to `.bak` before putting the new file in place. A crash or power cut in between made the app start with an **empty month**. No `fsync`. | Copy to `.bak`, atomic `os.replace`, `fsync`; loading falls back to `.bak` if the file is missing or damaged. |
| 3 | Mac | If macOS Documents access was declined (or Windows "Controlled folder access" blocked it), export said "Close it in Excel" or "Something unexpected went wrong". | Folder check before export with OS-specific steps to fix. |
| 4 | Excel rule | Nothing stopped an accidental change to the spreadsheet (a refactor, an openpyxl upgrade). | `tests/test_excel_lock.py` + snapshot; openpyxl pinned to 3.1.x; other deps capped below their next major. |
| 5 | Process | Tests only ran inside the Mac/Linux release builds; Windows releases ran none; nothing ran on a plain push. | `tests.yml` on Windows, Mac and Ubuntu for every push/PR; `release.ps1` runs the tests first. |
| 6 | Mac UI | Native Mac drop-downs ignore the app's styling; hint said "Ctrl+S" on Mac; blur needed the `-webkit-` prefix on older Safari. | Custom `select` style, ⌘S hint on Mac, prefix added. |
| 7 | Docs | README said "Mac (2020 or newer)", but the build only runs on Apple-chip Macs (some 2020 Macs are Intel). | README corrected. |
| 8 | Data safety | Switching months, rows or days threw away a half-typed entry without asking. | "Discard this entry?" prompt (`okToDiscardForm` in `app.js`). |
| 9 | Upkeep | `error.log` grew forever; settings imports could push the "before-import" entry backups out of the shared 20-file limit. | Log rotates at 1 MB (`error.log.1`); backups are pruned per kind. |
| 10 | Mac | No Intel build; the Documents prompt showed generic text. | `mac.yml` builds on `macos-latest` and `macos-15-intel` (`Emerge-Worklog-Mac-Intel.zip`); `build_mac.sh` adds usage text to Info.plist with `plutil` and re-signs. |
| 11 | Builds | Slow CI Macs failed the self-test because the window took over 20 s to appear. | Self-test waits up to 180 s per window event; build scripts wait 360 s. |

### Added in the second pass (UX)

- **Start from a recent day**: chips at the top of a new entry copy a recent trip's school, times and miles
  (`core.recent_patterns`, sent in `month_view["recent"]`). Only activities are left to type.
- **Typed times**: the picker has a text box (`830`, `4:30p`, Enter moves to the next time); typing a digit
  on a focused time button opens it prefilled. Parsing uses `core.parse_time`, same as import.
- **Month calendar** on the Month Log: done / needs a look / empty weekdays; clicking a day opens or starts it.
- **Dark mode** following the OS (`prefers-color-scheme`). All colours are CSS variables at the top of
  `styles.css`; the Sheet Preview deliberately stays light so it looks like Excel.

### Lessons

- openpyxl writes slightly different XML with and without `lxml` (`/>` vs ` />`). The lock test compares
  canonical (C14N) XML so it passes on every OS; `OPENPYXL_LXML=False` reproduces the no-lxml case.
- UI changes can be checked headless on Linux: serve `ui/` and fake `window.pywebview.api` with a small HTTP
  bridge to a real `Api`, then drive it with the pre-installed Playwright.

`export.py` and `template.xlsx` were **not touched**. The lock test was recorded before any other change
and still passes.

### Found, not changed (need a decision or a real Mac)

- **Gatekeeper / repeated permission prompts on Mac**: the real fix is an Apple Developer ID + notarization,
  but **there is no Apple Developer account and there won't be one** (Dec 15). So "Open Anyway" stays, and
  the instructions must keep it clear. A self-signed certificate kept as a GitHub secret would at least
  keep the same signature across builds, so macOS might remember the Documents permission after updates.
  Not done: it needs the maintainer's OK to store a signing key in the repo's secrets, and secrets don't
  move with a repo transfer.
- **Import duplicate check** (`importer.entry_key`) ignores activities and miles, so two different rows with
  the same date, school and times count as duplicates.
- **`ui/app.js` is one 1,270-line file**, with HTML in template strings. It works and is consistent, but
  splitting it by screen would make changes easier. This is cosmetic, so I left it alone.

---

## The CEO's Dec 9 Mac report: "the arrival where field is null"

Her screenshot shows columns A to I of one row: Arapahoe, departed 6:00 AM from Home-Wilmington,
arrived 9:15 AM at **Arapahoe-Arapahoe**, 122 miles. So column G (Arrived Where) is filled in there. The
return-trip Arrived Where (column O) is cut off. Replaying her setup through the real screens on a fresh
install (home Home-Wilmington, school Arapahoe at Arapahoe-Arapahoe, 122 miles), with a headless browser
on Linux:

- **Version from Dec 9 (577e3ba):** G and M filled, but E and O said `Home` (the placeholder home from
  before Settings were saved) and both miles were blank. Fixed on Dec 10 in 70b8057. Since d895958, any
  blank place column is flagged before export.
- **Current version:** every place column is filled (E/O Home-Wilmington, G/M Arapahoe-Arapahoe, 122 miles
  each way), for a school day and for a work-from-home day.

Not reproduced on the current version. She probably can't send the export, so the plan (Dec 15) is for her
to retry on a build of the current code. If it happens again, note which column is blank, then
look at Sheet Preview before exporting: any blank place column there is flagged in yellow.

## Open questions for the maintainer

1. **What exactly goes wrong on Mac?** Does it refuse to open ("damaged", "can't be opened", "not supported on
   this type of Mac"), show a blank window, or fail when exporting? Which Mac is it (Apple chip or Intel,
   macOS version)? "Not supported on this type of Mac" means an Intel Mac ran the Apple-chip zip.
2. **Do any coworkers have Intel Macs?** An Intel build now exists (`Emerge-Worklog-Mac-Intel.zip`), and its
   self-test passes on GitHub's Intel runner, but it hasn't been tried on a real Intel Mac.
3. ~~Apple Developer account~~ **Answered:** none, and the company won't get one. Builds stay ad-hoc signed.
4. ~~Access for Claude~~ **Resolved:** work happens in `Suteac-Git/Emerge-Worklog` for now and will be
   transferred to `Chris-Emerge` later. Release links in the README still point at `Chris-Emerge`. Don't
   publish releases from the Suteac copy.
5. ~~"Hero"~~ **Answered:** it was **Kiro** (Amazon's AI coding tool). No `.kiro/` folder or steering files
   were ever committed, so there is nothing to carry over; this file replaces them.
6. **The CEO-approved reference workbook**: the `Reference` tests skip without it. Keep it outside the repo
   (e.g. one folder up, named `Work Log *.xlsx`) on any machine that runs the full tests.
7. ~~People table~~ **Answered:** in practice one person per install. Settings now shows a simple "Your
   name" card when there's one person; "Add another person" brings back the full table. The data format
   (`employees`, `active_employee`) is unchanged.

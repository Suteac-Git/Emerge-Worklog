# Emerge Worklog

A desktop app (Windows, Mac and Ubuntu Linux) for the monthly payroll worklog. You enter each day by clicking
(school, times, next stop, activities), and it exports the month as
`Work Log <First> <Last> <Month> <Year>.xlsx` in the exact company format, with live Excel formulas.

## Get the app (no install needed)

1. Go to **[Releases](https://github.com/Chris-Emerge/emerge-worklog/releases/latest)** and download
   **Emerge-Worklog-Windows.exe**. Use that file, not the green "Code" button. "Code" downloads the source.
2. Move it somewhere permanent, like `Documents`, and double-click it.
   Tip: right-click it and choose **Send to, Desktop (create shortcut)**.
3. **First launch** opens **Settings**: enter your name, your schools (exactly as payroll codes them)
   and your mileage, then click **Save settings**.

**Updating:** download the newest `Emerge-Worklog-Windows.exe` and replace the old one. Your entries and
settings are stored in `%APPDATA%\Emerge Worklog`, so they're kept.

**Mac:** on an Apple-chip Mac (M1 or newer) download `Emerge-Worklog-Mac.zip`; on an older Intel Mac download
`Emerge-Worklog-Mac-Intel.zip` (Apple menu > About This Mac shows which: "Chip: Apple M…" or "Processor: Intel"). Unzip it, drag **Emerge Worklog** into
Applications. The first time, open **System Settings > Privacy & Security** and click **Open Anyway**.
The first export asks to access your **Documents** folder; click **Allow**.

**Ubuntu Linux** (22.04 or newer): download `Emerge-Worklog-Linux.tar.gz`, extract it, open a terminal
in the extracted folder and run `bash install.sh`. It adds **Emerge Worklog** to your app menu. Run it
again from a newer download to update. Data is kept in `~/.local/share/Emerge Worklog`.

Mac and Linux downloads are built on GitHub by `.github/workflows/mac.yml` and `linux.yml` when a
release is published. To rebuild one: Actions > the workflow > Run workflow, and type the tag exactly
(e.g. `v1.5.0`).

If Windows shows "Windows protected your PC", click **More info** and then **Run anyway**. The app isn't
code-signed, so Windows shows this the first time.

Versions 1.0.0 and 1.1.0 were ZIP downloads that crash with a `Python.Runtime.dll` error, because
Windows blocks files extracted from a downloaded ZIP. Delete those and use the current `.exe`.

## Build it yourself (developers)

1. **Install Python and Git** (one time). In PowerShell:
   ```powershell
   winget install --id Python.Python.3.12 -e --scope user
   winget install --id Git.Git -e
   ```
   Close and reopen PowerShell afterwards.
2. **Download the app:**
   ```powershell
   git clone https://github.com/Chris-Emerge/emerge-worklog.git
   cd emerge-worklog
   ```
3. **Build it:**
   ```powershell
   powershell -ExecutionPolicy Bypass -File build.ps1
   ```
   This installs what the app needs and creates `dist\Emerge Worklog\Emerge Worklog.exe`, plus an
   **Emerge Worklog** shortcut on your desktop.
4. **First launch:** the app opens on **Settings**. Enter:
   - your first and last name (used in the title, the file name and the Personel column)
   - your **schools**, spelled exactly as payroll codes them, and each school's location name
   - the one-way miles you know in the **mileage table**. Unknown legs can be saved to the table
     later, while you enter a day.
   - the current federal mileage rate

   Then click **Save settings**.

Your entries and settings are saved in `%APPDATA%\Emerge Worklog` on your PC. They are never part of
this repository, and rebuilding or updating the app doesn't touch them.

## Daily use

- **Daily Entry:** pick the school, click each time, pick your next stop (Home or another school),
  type your activities and save. On a multi-school day, **Save & start … row** fills in the shared leg.
  - **Start from a recent day:** the buttons at the top copy the school, times and miles of a recent
    trip. Only the activities are left to type.
  - **Typing times:** in the time picker, type `830`, `8:30` or `4:30p` and press Enter. You can also
    focus a time button and just start typing.
- **Month Log:** a calendar strip shows which weekdays are done, need a look, or are still empty. Click a
  day to open it, or to start a new entry on that date. Edit or delete any row below it. Rows with
  problems (for example a date outside the month) are flagged.
- If you switch away from an entry you haven't saved, the app asks before throwing it away.
- The app follows your computer's light or dark setting. The Sheet Preview always stays light, like Excel.
- **Sheet Preview:** shows exactly what the exported sheet will look like.
- **Export .xlsx** saves the file (default folder: `Documents\Worklogs`).

## Publishing a new version (maintainers)

Commit and push your changes, then:

```powershell
powershell -ExecutionPolicy Bypass -File release.ps1 1.1.0
```

This makes a clean build with no personal defaults, checks it for personal data, zips it and
publishes it on the Releases page. Never share your own `dist` folder: it contains your
`defaults.local.json`.

## Optional: pre-filled defaults

`worklog\assets\defaults.local.json` (git-ignored) can pre-fill name, schools, locations and
mileage for one person's build. It uses the same keys as Settings. If it's missing, the app starts
blank and asks for setup.

## For maintainers

- Tests: `python -m unittest discover -s tests -t . -v` (some tests drive real Excel and are skipped
  without it; the reference-workbook tests only run if the approved workbook is present locally).
  They run on Windows, Mac and Ubuntu for every push (`.github/workflows/tests.yml`).
- The exported spreadsheet is frozen: `tests/test_excel_lock.py` fails if any cell, style, formula,
  row height or print setting of an export changes. See `CLAUDE.md` before changing it.
- Only one copy of the app can be open at a time (a second one says it's already open), so two
  windows can't save over each other's entries.
- `tools\make_template.py` rebuilds `worklog\assets\template.xlsx` from an approved workbook and
  strips personal data.
- `set_icon.ps1` changes the app icon.

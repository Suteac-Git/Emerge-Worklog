# Publish a ready-to-run download on GitHub Releases.
#   powershell -ExecutionPolicy Bypass -File release.ps1 1.2.0
# Makes a clean single-file build (no personal defaults), tests it the way a
# coworker would get it, and uploads it.
param([Parameter(Mandatory = $true)][string]$Version)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
$tag = "v$($Version.TrimStart('v'))"

if (git status --porcelain) { throw "Commit and push your changes before releasing." }

# Every test must pass, including the frozen-spreadsheet check (tests\test_excel_lock.py).
$py = & "$PSScriptRoot\find_python.ps1"
& $py -m pip install --disable-pip-version-check --quiet -r requirements.txt
& $py -m unittest discover -s tests -t .
if ($LASTEXITCODE -ne 0) { throw "Tests failed. Not releasing." }

& "$PSScriptRoot\build.ps1" -Clean
$exe = "release\Emerge Worklog.exe"

# Test it as a download: mark it "from the internet", run it with a blank
# data folder, and have it save an entry and export.
& "$PSScriptRoot\tests\test_download.ps1" -Exe $exe
if ($LASTEXITCODE -ne 0) { throw "The release build failed its download test. Not releasing." }

$asset = "release\Emerge-Worklog-Windows.exe"
Copy-Item $exe $asset -Force

# Notes go through a file: Windows PowerShell mangles quotes in arguments to other programs.
$notesFile = Join-Path $env:TEMP "emerge-worklog-release-notes.md"
$notes = @'
### Windows
**Download `Emerge-Worklog-Windows.exe` below and double-click it.** Nothing to install or extract.

- The first time, Windows may say "Windows protected your PC". Click **More info**, then **Run anyway**.
- Keep the file somewhere permanent (like Documents) and make a shortcut: right-click it, choose **Send to, Desktop (create shortcut)**.

### Mac
**Apple-chip Macs (M1 or newer): download `Emerge-Worklog-Mac.zip` below. Older Intel Macs: download `Emerge-Worklog-Mac-Intel.zip`.** Apple menu > **About This Mac** shows which you have ("Chip: Apple M…" or "Processor: Intel"). Both appear here about 10 minutes after the release is published.

1. Double-click the ZIP to unzip it, then drag **Emerge Worklog** into your **Applications** folder.
2. Open it. The first time, macOS says it can't check the app. Click **Done** (or **OK**), open **System Settings > Privacy & Security**, scroll down and click **Open Anyway** next to Emerge Worklog, then confirm.
3. After that it opens normally.
4. The first time you export, macOS asks to let Emerge Worklog access your **Documents** folder (where worklogs are saved). Click **Allow**.

### Ubuntu Linux (22.04 or newer)
**Download `Emerge-Worklog-Linux.tar.gz` below.** It appears here a few minutes after the release is published.

1. Right-click the file and choose **Extract Here**.
2. Open the extracted **Emerge-Worklog** folder, right-click an empty spot, choose **Open in Terminal**, then type `bash install.sh` and press Enter.
3. Open **Emerge Worklog** from your app menu (press the Super key and type Emerge). If the installer says to run a `sudo apt install` line, do that first.

### Everyone
- First launch opens **Settings**. Import a past worklog to fill in your name, schools and mileage, or enter them, then **Save settings**.
- Updating: download the new file and replace the old one. Your entries and settings are kept.
'@
[IO.File]::WriteAllText($notesFile, $notes)   # UTF-8 without a byte-order mark
gh release create $tag $asset --title "Emerge Worklog $tag" --notes-file $notesFile --latest
$created = $LASTEXITCODE -eq 0
Remove-Item $notesFile -ErrorAction SilentlyContinue
if (-not $created) { throw "Couldn't create the GitHub release" }
Write-Output "Released $tag. The Mac version is being built on GitHub and will be attached in about 10 minutes."

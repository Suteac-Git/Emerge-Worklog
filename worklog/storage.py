"""JSON storage in the user's app-data folder:
  Windows  %APPDATA%\\Emerge Worklog
  Mac      ~/Library/Application Support/Emerge Worklog
Writes are atomic and the previous version is kept as a .bak file."""
from __future__ import annotations

import copy
import json
import os
import shutil
import sys
from pathlib import Path

from .core import default_settings

APP_NAME = "Emerge Worklog"


def data_path() -> Path:
    """Where this user's entries and settings live (not created)."""
    if os.environ.get("EMERGE_WORKLOG_DATA"):
        return Path(os.environ["EMERGE_WORKLOG_DATA"])
    if sys.platform == "darwin":
        return Path.home() / "Library" / "Application Support" / APP_NAME
    if os.name == "nt":
        return Path(os.environ.get("APPDATA", str(Path.home()))) / APP_NAME
    return Path(os.environ.get("XDG_DATA_HOME", str(Path.home() / ".local" / "share"))) / APP_NAME


def data_dir() -> Path:
    p = data_path()
    p.mkdir(parents=True, exist_ok=True)
    return p


def default_export_dir() -> str:
    return str(Path.home() / "Documents" / "Worklogs")


def _read(path: Path, default):
    """The saved data, falling back to the .bak copy if the file is missing
    or damaged (e.g. the PC lost power mid-save)."""
    bak = path.with_suffix(path.suffix + ".bak")
    if not path.exists() and not bak.exists():
        return copy.deepcopy(default)
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        if bak.exists():
            return json.loads(bak.read_text(encoding="utf-8"))
        raise


def _write(path: Path, data) -> None:
    """Atomic save. The file on disk is always either the old or the new
    version, never missing or half-written, and the old one is kept as .bak."""
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as fh:
        fh.write(json.dumps(data, indent=2))
        fh.flush()
        os.fsync(fh.fileno())
    if path.exists():
        try:
            shutil.copy2(path, path.with_suffix(path.suffix + ".bak"))
        except OSError:
            pass
    os.replace(tmp, path)


LOG_LIMIT = 1_000_000   # bytes; error.log moves to error.log.1 past this


def append_error_log(root: Path, title: str, text: str) -> Path | None:
    """Add to <root>/error.log, keeping it (and one older error.log.1) small."""
    from datetime import datetime
    try:
        root.mkdir(parents=True, exist_ok=True)
        log = root / "error.log"
        if log.exists() and log.stat().st_size > LOG_LIMIT:
            os.replace(log, root / "error.log.1")
        with open(log, "a", encoding="utf-8") as fh:
            fh.write(f"\n[{datetime.now():%Y-%m-%d %H:%M:%S}] {title}\n{text}")
        return log
    except OSError:
        return None


class AlreadyRunning(Exception):
    """Another copy of the app already has this data folder open."""


class InstanceLock:
    """Only one copy of the app may use a data folder at a time. Two open
    windows would each keep their own list of entries in memory and overwrite
    each other's saves. The OS releases the lock if the app crashes."""

    def __init__(self, root: Path):
        root.mkdir(parents=True, exist_ok=True)
        self.path = root / "app.lock"
        self._fh = open(self.path, "a+")
        try:
            if os.name == "nt":
                import msvcrt
                self._fh.seek(0)
                msvcrt.locking(self._fh.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(self._fh.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self._fh.close()
            raise AlreadyRunning() from None

    def release(self) -> None:
        if self._fh and not self._fh.closed:
            self._fh.close()   # closing the file releases the lock


class Store:
    def __init__(self, root: Path | None = None):
        self.root = Path(root) if root else data_dir()
        self.root.mkdir(parents=True, exist_ok=True)
        self.settings_path = self.root / "settings.json"
        self.entries_path = self.root / "entries.json"
        self.settings = self._load_settings()
        self.entries: list[dict] = _read(self.entries_path, [])

    def _load_settings(self) -> dict:
        defaults = default_settings()
        s = _read(self.settings_path, defaults)
        for k, v in defaults.items():
            s.setdefault(k, copy.deepcopy(v))
        if not s.get("export_dir"):
            s["export_dir"] = default_export_dir()
        return s

    def save_settings(self) -> None:
        _write(self.settings_path, self.settings)

    def save_entries(self) -> None:
        _write(self.entries_path, self.entries)

    def month_entries(self, month: str, emp_id: str | None = None) -> list[dict]:
        emp_id = emp_id or self.settings["active_employee"]
        return [e for e in self.entries
                if e.get("sheet_month") == month and e.get("employee_id") == emp_id]

    def months(self, emp_id: str | None = None) -> list[str]:
        emp_id = emp_id or self.settings["active_employee"]
        return sorted({e["sheet_month"] for e in self.entries if e.get("employee_id") == emp_id})

    def upsert(self, entry: dict) -> dict:
        for i, e in enumerate(self.entries):
            if e["id"] == entry["id"]:
                self.entries[i] = entry
                break
        else:
            self.entries.append(entry)
        self.save_entries()
        return entry

    def backup(self, label: str, data=None, keep: int = 20) -> Path:
        """Copy `data` (default: all entries) to backups/<label>-<timestamp>.json
        (newest `keep` kept)."""
        from datetime import datetime, timedelta
        folder = self.root / "backups"
        folder.mkdir(exist_ok=True)
        # Windows' clock can return the same time for two quick backups; nudge the stamp so
        # neither overwrites the other. Names then sort oldest-first.
        stamp = datetime.now()
        while (path := folder / f"{label}-{stamp:%Y%m%d-%H%M%S-%f}.json").exists():
            stamp += timedelta(microseconds=1)
        path.write_text(json.dumps(self.entries if data is None else data, indent=2), encoding="utf-8")
        # Keep `keep` of each kind, so settings backups never push out entry backups.
        for old in sorted(folder.glob(f"{label}-[0-9]*.json"), key=lambda q: q.name)[:-keep]:
            try:
                old.unlink()
            except OSError:
                pass
        return path

    def delete(self, entry_id: str) -> bool:
        before = len(self.entries)
        self.entries = [e for e in self.entries if e["id"] != entry_id]
        if len(self.entries) != before:
            self.save_entries()
            return True
        return False

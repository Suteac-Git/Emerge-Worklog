"""Methods the UI calls (exposed to JavaScript by pywebview).

Every method returns plain JSON-able data. Errors come back as
{"error": "..."} so the UI can show them instead of crashing.
"""
from __future__ import annotations

import copy
import functools
import os
import subprocess
import sys
import traceback
from datetime import date, datetime
from pathlib import Path

from . import core, export, importer, settings_io
from .storage import Store, append_error_log


def _safe(fn):
    @functools.wraps(fn)
    def wrapper(*a, **kw):
        try:
            return fn(*a, **kw)
        except ValueError as ex:
            return {"error": str(ex)}
        except Exception as ex:  # surface anything unexpected to the UI
            traceback.print_exc()
            try:
                log = append_error_log(Path(a[0]._store.root), fn.__name__, traceback.format_exc())
            except Exception:
                log = None
            where = f" Details were saved to {log}." if log else ""
            return {"error": f"Something unexpected went wrong ({type(ex).__name__}: {ex}). Try again. If it keeps "
                             f"happening, send this message to whoever supports the app.{where}"}
    return wrapper


def _check_folder(folder) -> None:
    """Make sure the export folder exists and the app may save in it, with a
    message that says how to fix it if not. macOS asks once before an app may
    use Documents; if that was declined, every save there fails. Windows'
    "Controlled folder access" can block Documents the same way."""
    if not folder or not str(folder).strip():
        raise ValueError("Choose an export folder first (Settings > Export folder).")
    p = Path(folder)
    try:
        p.mkdir(parents=True, exist_ok=True)
        probe = p / f".emerge-worklog-{os.getpid()}.tmp"
        probe.write_bytes(b"")
        probe.unlink()
    except PermissionError:
        if sys.platform == "darwin":
            how = ("Open System Settings > Privacy & Security > Files and Folders, find Emerge Worklog and "
                   "turn on the folder it needs (usually Documents). Or choose a different export folder.")
        elif sys.platform == "win32":
            how = ("If Windows Security showed \"Unauthorized changes blocked\", allow Emerge Worklog under "
                   "Windows Security > Virus & threat protection > Manage ransomware protection > Allow an app through "
                   "Controlled folder access. Or choose a different export folder.")
        else:
            how = "Choose a different export folder."
        raise ValueError(f"Emerge Worklog isn't allowed to save in {p}. {how}") from None
    except OSError as ex:
        raise ValueError(f"Couldn't use the export folder {p} ({ex.strerror or ex}). "
                         "Choose a different export folder.") from None


class Api:
    def __init__(self, store: Store | None = None):
        self._store = store or Store()
        self._pending_import = None   # parsed file waiting for the user to confirm
        self._undo_import = None      # entries as they were before the last import
        self._pending_settings = None  # checked settings file waiting to be confirmed
        self._undo_settings = None     # settings as they were before the last settings import
        self._window = None

    def _bind(self, window):
        self._window = window

    # ------------------------------------------------------------- state --
    @property
    def _s(self):
        return self._store.settings

    @_safe
    def bootstrap(self):
        today = date.today()
        months = self._store.months()
        cur = today.strftime("%Y-%m")
        return {"settings": self._s, "months": months, "month": cur,
                "needs_setup": core.needs_setup(self._s),
                "today": today.isoformat(), "locations": core.all_locations(self._s),
                "data_dir": str(self._store.root)}

    @_safe
    def month_view(self, month: str):
        entries = self._store.month_entries(month)
        calc = core.compute_month(entries, self._s, month)
        rows = []
        for r in calc["rows"]:
            e = r["entry"]
            rows.append({
                "entry": e, "sheet_row": r["sheet_row"],
                "travel": core.fmt_hours(r["travel"]), "work": core.fmt_hours(r["work"]),
                "warnings": core.entry_warnings(e, self._s, month, entries),
            })
        sheet_warn = core.month_warnings(entries, self._s)
        return {
            "month": month, "title": core.month_title(month), "rows": rows,
            "totals": {
                "miles": calc["miles"], "dollars": calc["dollars"], "rate": calc["rate"],
                "travel": core.fmt_hours(calc["travel"]), "work": core.fmt_hours(calc["work"]),
                "grand": core.fmt_hours(calc["grand"]), "days": calc["days"],
                "avg": core.fmt_hours(calc["avg"]) if calc["avg"] is not None else "#DIV/0!",
            },
            "sheet_warnings": sheet_warn,
            "warning_count": sum(len(r["warnings"]) for r in rows) + len(sheet_warn),
            "preview": self._preview(entries, month, calc),
            "layout": core.layout(calc["row_count"]),
            "filename": core.export_filename(self._s, month),
            "recent": core.recent_patterns(
                [x for x in self._store.entries if x.get("employee_id") == self._s["active_employee"]],
                self._s["home_location"]),
            "export_dir": self._s["export_dir"],
        }

    # ----------------------------------------------------------- helpers --
    @_safe
    def parse_time(self, text, prev=None):
        m = core.parse_time(text, prev)
        return {"minutes": m, "text": core.fmt_time(m)}

    @_safe
    def lookup_miles(self, a, b):
        return {"miles": core.lookup_miles(self._s, a, b)}

    @_safe
    def preview_entry(self, raw: dict, month: str):
        e = core.normalize_entry(raw, self._s)
        siblings = [x for x in self._store.month_entries(month) if x["id"] != raw.get("id")]
        siblings.append(e)
        travel, work = core.row_travel(e), core.row_work(e)
        miles = sum(v for v in (e["miles_out"], e["miles_ret"]) if isinstance(v, int))
        travel_ready = e["no_travel"] or all(e[k] is not None for k in ("dep_time", "arr_time", "ret_dep", "ret_arr"))
        work_ready = e["begin"] is not None and e["end"] is not None
        return {
            "travel": core.fmt_hours(travel) if travel_ready else "—",
            "work": core.fmt_hours(work) if work_ready else "—", "miles": miles,
            "dollars": core.money(miles * float(self._s["rate"])),
            "warnings": core.entry_warnings(e, self._s, month, siblings),
        }

    # ----------------------------------------------------------- entries --
    @_safe
    def save_entry(self, raw: dict, month: str, remember_out=False, remember_ret=False):
        e = core.normalize_entry(raw, self._s)
        e["id"] = raw.get("id") or core.new_id()
        e["sheet_month"] = month
        e["employee_id"] = self._s["active_employee"]
        old = next((x for x in self._store.entries if x["id"] == e["id"]), None)
        e["created"] = old.get("created") if old else datetime.now().isoformat(timespec="seconds")
        changed = False
        if remember_out and isinstance(e["miles_out"], int) and e["dep_from"] and e["arr_where"]:
            core.set_distance(self._s, e["dep_from"], e["arr_where"], e["miles_out"]); changed = True
        if remember_ret and isinstance(e["miles_ret"], int) and e["ret_from"] and e["ret_where"]:
            core.set_distance(self._s, e["ret_from"], e["ret_where"], e["miles_ret"]); changed = True
        if changed:
            self._store.save_settings()
        self._store.upsert(e)
        nxt = None
        home = self._s["home_location"]
        if e["miles_ret"] != core.NA and e["ret_where"]:
            if e["ret_where"] != home:
                nxt = core.draft_next(e, self._s)
            elif raw.get("next_wfh") and not e["wfh"]:
                nxt = core.draft_next(e, self._s, wfh=True)   # headed home to keep working
        return {"entry": e, "next": nxt, "view": self.month_view(month)}

    @_safe
    def delete_entry(self, entry_id: str, month: str):
        self._store.delete(entry_id)
        return self.month_view(month)

    @_safe
    def draft_next(self, raw: dict, wfh: bool = False):
        return core.draft_next(core.normalize_entry(raw, self._s), self._s, wfh=wfh)

    # ---------------------------------------------------------- settings --
    @_safe
    def save_settings(self, new: dict):
        s = settings_io.clean_settings(new, self._s)
        self._store.settings = s
        self._store.save_settings()
        return {"settings": s, "locations": core.all_locations(s)}

    # ---------------------------------------------------- settings files --
    @_safe
    def export_settings(self):
        import webview
        start = str(Path(self._s.get("export_dir") or Path.home()))
        res = self._window.create_file_dialog(
            webview.FileDialog.SAVE, directory=start,
            save_filename=settings_io.default_filename(self._s), file_types=("Settings file (*.json)",))
        if not res:
            return {"cancelled": True}
        return self.export_settings_to(res[0] if isinstance(res, (list, tuple)) else res)

    @_safe
    def export_settings_to(self, path: str):
        return {"path": str(settings_io.write_file(path, self._s))}

    @_safe
    def settings_import_preview(self):
        import webview
        res = self._window.create_file_dialog(
            webview.FileDialog.OPEN, file_types=("Settings file (*.json)", "All files (*.*)"))
        if not res:
            return {"cancelled": True}
        return self.preview_settings_file(res[0] if isinstance(res, (list, tuple)) else res)

    @_safe
    def preview_settings_file(self, path: str):
        """Check a settings file and describe both ways of importing it. Nothing is saved yet."""
        name = Path(path).name
        incoming = settings_io.read_file(path)
        try:
            replaced, replace_lines = settings_io.plan_replace(self._s, incoming)
            merged, merge_lines, merge_notes = settings_io.plan_merge(self._s, incoming)
        except ValueError as ex:
            raise ValueError(f"\"{name}\" can't be imported: {ex}") from None
        token = core.new_id()
        self._pending_settings = {"token": token, "replace": replaced, "merge": merged}
        e = core.employee(replaced)
        return {"token": token, "file": name, "from": f"{e['first']} {e['last']}".strip(),
                "schools": len(replaced["schools"]), "legs": len(replaced["distances"]),
                "replace": replace_lines, "merge": merge_lines, "merge_notes": merge_notes}

    @_safe
    def settings_import_commit(self, token: str, mode: str):
        p = self._pending_settings
        if not p or p["token"] != token:
            raise ValueError("This import is no longer ready. Choose the file again.")
        if mode not in ("replace", "merge"):
            raise ValueError(f"Unknown import mode '{mode}'.")
        before = copy.deepcopy(self._s)
        self._store.backup("settings-before-import", before)
        self._store.settings = copy.deepcopy(p[mode])
        try:
            self._store.save_settings()
        except OSError as ex:
            self._store.settings = before
            raise ValueError(f"Couldn't save the settings ({ex.strerror or ex}). Nothing was changed.") from None
        self._pending_settings = None
        self._undo_settings = {"token": core.new_id(), "settings": before}
        return {"settings": self._s, "locations": core.all_locations(self._s), "undo": self._undo_settings["token"]}

    @_safe
    def settings_import_undo(self, token: str):
        u = self._undo_settings
        if not u or u["token"] != token:
            raise ValueError("There's nothing to undo. The import was already undone, or the app was restarted. "
                             "A copy from before the import is in the backups folder.")
        self._store.settings = u["settings"]
        self._store.save_settings()
        self._undo_settings = None
        return {"settings": self._s, "locations": core.all_locations(self._s)}

    # ------------------------------------------------------------ export --
    @_safe
    def export_info(self, month: str):
        path = Path(self._s["export_dir"]) / core.export_filename(self._s, month)
        return {"path": str(path), "exists": path.exists()}

    @_safe
    def export(self, month: str):
        entries = self._store.month_entries(month)
        if not entries:
            raise ValueError("There are no entries for this month yet.")
        _check_folder(self._s["export_dir"])
        path = export.export_month(entries, self._s, month, self._s["export_dir"])
        return {"path": str(path)}

    @_safe
    def open_path(self, path: str, reveal=False):
        """Open a file, or show it in Explorer / Finder."""
        if not Path(path).exists():
            raise ValueError(f"Couldn't find {path}. It may have been moved or deleted.")
        if sys.platform == "win32":
            if reveal:
                subprocess.Popen(["explorer", "/select,", os.path.normpath(path)])
            else:
                os.startfile(path)
        elif sys.platform == "darwin":
            subprocess.Popen(["open", "-R", path] if reveal else ["open", path])
        else:
            subprocess.Popen(["xdg-open", str(Path(path).parent) if reveal else path])
        return {"ok": True}

    @_safe
    def choose_folder(self):
        import webview
        res = self._window.create_file_dialog(webview.FileDialog.FOLDER, directory=self._s["export_dir"])
        return {"path": res[0] if res else None}

    # ------------------------------------------------------------ import --
    @_safe
    def import_preview(self, month: str):
        """Step 1: pick a file and check it. Nothing is saved yet."""
        import webview
        res = self._window.create_file_dialog(
            webview.FileDialog.OPEN,
            file_types=("Excel workbook (*.xlsx;*.xlsm)", "All files (*.*)"))
        if not res:
            return {"cancelled": True}
        return self.preview_import_file(res[0] if isinstance(res, (list, tuple)) else res, month)

    @_safe
    def preview_import_file(self, path: str, month: str):
        data = importer.read_workbook(path, self._s, month)
        target = data["month"]
        existing = {importer.entry_key(x) for x in self._store.month_entries(target)}
        rows = []
        for e in data["entries"]:
            rows.append({"row": e["_row"], "date": e["date"], "school": e["school"],
                         "begin": core.fmt_time(e["begin"]), "end": core.fmt_time(e["end"]),
                         "duplicate": importer.entry_key(e) in existing})
        token = core.new_id()
        self._pending_import = {"token": token, "month": target, "entries": data["entries"],
                                "suggestions": data["suggestions"]}
        counts = {lvl: sum(i["level"] == lvl for i in data["issues"]) for lvl in ("error", "warn", "info")}
        return {"token": token, "file": data["file"], "sheet": data["sheet"], "month": target,
                "title": core.month_title(target), "rows": rows, "issues": data["issues"], "counts": counts,
                "existing": len(self._store.month_entries(target)),
                "duplicates": sum(r["duplicate"] for r in rows), "suggestions": data["suggestions"]}

    @_safe
    def import_commit(self, token: str, mode: str = "add", apply: dict | None = None):
        """Step 2: save the checked rows. mode 'add' skips rows already in the
        month; 'replace' swaps out the month's rows. `apply` picks which settings
        suggestions to add (schools, home, legs, places, name). Backups are kept
        and the whole import, settings included, can be undone."""
        p = self._pending_import
        if not p or p["token"] != token:
            raise ValueError("This import is no longer ready. Choose the file again.")
        if mode not in ("add", "replace"):
            raise ValueError(f"Unknown import mode '{mode}'.")
        new_settings = None
        if apply and any(apply.values()):
            try:
                new_settings = importer.apply_suggestions(self._s, p["suggestions"], apply)
            except ValueError as ex:
                raise ValueError(f"Couldn't add the sheet's details to your settings: {ex} Nothing was changed.") from None
        target = p["month"]
        before = copy.deepcopy(self._store.entries)
        before_settings = copy.deepcopy(self._s)
        self._store.backup("before-import")
        if new_settings is not None:
            self._store.backup("settings-before-import", before_settings)
        existing = self._store.month_entries(target)
        if mode == "replace":
            ids = {e["id"] for e in existing}
            new = [e for e in self._store.entries if e["id"] not in ids]
            keys = set()
        else:
            new = list(self._store.entries)
            keys = {importer.entry_key(x) for x in existing}
        now = datetime.now().isoformat(timespec="seconds")
        added = skipped = 0
        for e in p["entries"]:
            if importer.entry_key(e) in keys:
                skipped += 1
                continue
            e = {k: v for k, v in e.items() if not k.startswith("_")}
            e.update(id=core.new_id(), sheet_month=target, employee_id=self._s["active_employee"], created=now)
            new.append(e)
            added += 1
        self._store.entries = new
        try:
            self._store.save_entries()
            if new_settings is not None:
                self._store.settings = new_settings
                self._store.save_settings()
        except OSError as ex:
            self._store.entries, self._store.settings = before, before_settings   # all or nothing
            try:
                self._store.save_entries()
                self._store.save_settings()
            except OSError:
                pass
            raise ValueError(f"Couldn't save the import ({ex.strerror or ex}). Nothing was changed.") from None
        self._pending_import = None
        self._undo_import = {"token": core.new_id(), "entries": before,
                             "settings": before_settings if new_settings is not None else None}
        return {"month": target, "added": added, "skipped": skipped,
                "replaced": len(existing) if mode == "replace" else 0, "undo": self._undo_import["token"],
                "settings_changed": new_settings is not None,
                "settings": self._s, "locations": core.all_locations(self._s)}

    @_safe
    def import_undo(self, token: str):
        u = self._undo_import
        if not u or u["token"] != token:
            raise ValueError("There's nothing to undo. The import was already undone, or the app was restarted. "
                             "A copy from before the import is in the backups folder.")
        self._store.backup("before-undo")
        self._store.entries = u["entries"]
        self._store.save_entries()
        if u.get("settings") is not None:
            self._store.settings = u["settings"]
            self._store.save_settings()
        self._undo_import = None
        return {"ok": True, "settings": self._s, "locations": core.all_locations(self._s)}

    # ----------------------------------------------------------- preview --
    def _preview(self, entries, month, calc):
        """Cell-by-cell display of the exported sheet (rows 1-36, A-R)."""
        emp = core.employee(self._s)
        lay = core.layout(calc["row_count"])
        grid = [["" for _ in range(18)] for _ in range(lay["avg"])]

        def put(ref, val):
            col = ord(ref[0]) - 65
            grid[int(ref[1:]) - 1][col] = val
        put("A1", self._s["company"])
        put("A2", f"{emp['first']} {emp['last']} {core.month_title(month)} Worklog")
        put("N1", "Start Date:"); put("O1", core.fmt_date_sheet(calc["start"]))
        put("N2", "End Date:"); put("O2", core.fmt_date_sheet(calc["end"]))
        put("N3", "Total Work Days:"); put("O3", str(calc["days"]))
        h5 = ["", "", "", "Time", "Departed", "Time", "Arrived", "Miles", "Began", "", "Ended",
              "Departed", "Departed", "Arrived", "Arrived", "Miles", "Total Hours", ""]
        h6 = ["Date", "Personel", "School", "Departed", "From", "Arrived", "Where", "Traveled",
              "Work", "Activities", "Work", "(return)", "From", "(return)", "Where", "Traveled",
              "Travel", "Work"]
        grid[4], grid[5] = h5, h6
        for r in range(core.FIRST_ROW, lay["last_data"] + 1):
            grid[r - 1][16] = "0:00"
            grid[r - 1][17] = "0:00"
        m = lambda v: "" if v is None else str(v)
        for r in calc["rows"]:
            e, idx = r["entry"], r["sheet_row"] - 1
            grid[idx] = [
                core.fmt_date_sheet(e["date"]), emp["short"], e["school"],
                core.fmt_time(e["dep_time"]), e["dep_from"], core.fmt_time(e["arr_time"]), e["arr_where"],
                m(e["miles_out"]), core.fmt_time(e["begin"]), e["activities"], core.fmt_time(e["end"]),
                core.fmt_time(e["ret_dep"]), e["ret_from"], core.fmt_time(e["ret_arr"]), e["ret_where"],
                m(e["miles_ret"]), core.fmt_hours(r["travel"]), core.fmt_hours(r["work"]),
            ]
        t, d, g, a = lay["totals"], lay["dollars"], lay["grand"], lay["avg"]
        put(f"E{t}", "Miles:"); put(f"F{t}", f"{calc['miles']:,}")
        put(f"P{t}", "TOTALS:"); put(f"Q{t}", core.fmt_hours(calc["travel"])); put(f"R{t}", core.fmt_hours(calc["work"]))
        put(f"E{d}", "Dollars:"); put(f"F{d}", f"$ {calc['dollars']:,.2f}")
        put(f"Q{g}", "GRAND TOTAL:"); put(f"R{g}", core.fmt_hours(calc["grand"]))
        put(f"Q{a}", "Average Hours/Day:")
        put(f"R{a}", core.fmt_hours(calc["avg"]) if calc["avg"] is not None else "#DIV/0!")
        return grid

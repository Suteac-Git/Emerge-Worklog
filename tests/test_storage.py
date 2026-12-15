"""Saving data safely, one copy of the app at a time, and clear export-folder errors.
Run from the app folder:  python -m unittest discover -s tests -t . -v
"""
import copy
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))

from worklog import api as api_mod  # noqa: E402
from worklog.api import Api  # noqa: E402
from worklog import storage  # noqa: E402
from worklog.storage import AlreadyRunning, InstanceLock, Store, append_error_log  # noqa: E402
from tests.fixture import MONTH, SETTINGS  # noqa: E402


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = Path(tempfile.mkdtemp())

    def tearDown(self):
        shutil.rmtree(self.tmp, ignore_errors=True)


class SafeSaves(Base):
    def test_previous_version_kept_as_bak(self):
        s = Store(self.tmp)
        s.entries = [{"id": "a"}]
        s.save_entries()
        s.entries = [{"id": "a"}, {"id": "b"}]
        s.save_entries()
        self.assertEqual(len(json.loads((self.tmp / "entries.json").read_text())), 2)
        self.assertEqual(len(json.loads((self.tmp / "entries.json.bak").read_text())), 1)
        self.assertFalse((self.tmp / "entries.json.tmp").exists())

    def test_missing_file_falls_back_to_bak(self):
        """A save interrupted between steps must never look like an empty month."""
        s = Store(self.tmp)
        s.entries = [{"id": "a"}]
        s.save_entries()
        s.save_entries()
        (self.tmp / "entries.json").unlink()
        self.assertEqual(Store(self.tmp).entries, [{"id": "a"}])

    def test_damaged_file_falls_back_to_bak(self):
        s = Store(self.tmp)
        s.entries = [{"id": "a"}]
        s.save_entries()
        s.save_entries()
        (self.tmp / "entries.json").write_text('[{"id": "a"', encoding="utf-8")
        self.assertEqual(Store(self.tmp).entries, [{"id": "a"}])

    def test_fresh_folder_is_empty(self):
        self.assertEqual(Store(self.tmp).entries, [])


class BackupsAndLog(Base):
    def test_each_kind_of_backup_keeps_its_own_history(self):
        s = Store(self.tmp)
        for _ in range(3):
            s.backup("before-import", keep=2)
        for _ in range(5):
            s.backup("settings-before-import", {"x": 1}, keep=2)
        names = sorted(q.name for q in (self.tmp / "backups").glob("*.json"))
        self.assertEqual(sum(n.startswith("before-import-") for n in names), 2)
        self.assertEqual(sum(n.startswith("settings-before-import-") for n in names), 2)

    def test_quick_backups_never_overwrite_each_other(self):
        # Windows' clock can give two quick backups the same time.
        from datetime import datetime
        frozen = datetime(2026, 12, 15, 9, 0, 0)
        s = Store(self.tmp)
        with mock.patch("datetime.datetime") as dt:
            dt.now.return_value = frozen
            paths = [s.backup("before-import", {"n": i}, keep=2) for i in range(3)]
        self.assertEqual(len(set(paths)), 3)
        kept = sorted(q.name for q in (self.tmp / "backups").glob("before-import-*.json"))
        self.assertEqual([json.loads((self.tmp / "backups" / n).read_text())["n"] for n in kept], [1, 2])

    def test_error_log_stays_small(self):
        with mock.patch.object(storage, "LOG_LIMIT", 200):
            for i in range(20):
                append_error_log(self.tmp, "test", "x" * 50)
        self.assertLessEqual((self.tmp / "error.log").stat().st_size, 200 + 100)
        self.assertTrue((self.tmp / "error.log.1").exists())
        self.assertEqual(sorted(q.name for q in self.tmp.glob("error.log*")), ["error.log", "error.log.1"])


class OneCopyAtATime(Base):
    def test_second_lock_is_refused_then_allowed_after_release(self):
        first = InstanceLock(self.tmp)
        # Another process, like a second double-click on the app.
        probe = ("import sys; sys.path.insert(0, sys.argv[1]); from pathlib import Path\n"
                 "from worklog.storage import InstanceLock, AlreadyRunning\n"
                 "try:\n    InstanceLock(Path(sys.argv[2])); print('got')\n"
                 "except AlreadyRunning:\n    print('refused')")
        run = lambda: subprocess.run([sys.executable, "-c", probe, str(APP), str(self.tmp)],
                                     capture_output=True, text=True, timeout=60).stdout.strip()
        self.assertEqual(run(), "refused")
        first.release()
        self.assertEqual(run(), "got")

    def test_app_says_it_is_already_open(self):
        import main
        lock = InstanceLock(self.tmp)
        try:
            with mock.patch.object(main, "DATA_DIR", self.tmp), \
                    mock.patch.object(main, "show_message") as shown, \
                    mock.patch.object(main, "unblock_own_files", return_value=0):
                main.main()   # returns before opening a window
        finally:
            lock.release()
        shown.assert_called_once()
        self.assertIn("already open", shown.call_args[0][0])
        self.assertIs(shown.call_args[1].get("error"), False)

    def test_lock_does_not_touch_data(self):
        lock = InstanceLock(self.tmp)
        try:
            s = Store(self.tmp)
            s.entries = [{"id": "a"}]
            s.save_entries()
        finally:
            lock.release()
        self.assertEqual(Store(self.tmp).entries, [{"id": "a"}])


class ExportFolder(Base):
    def api(self, export_dir):
        store = Store(self.tmp / "data")
        store.settings = dict(copy.deepcopy(SETTINGS), export_dir=str(export_dir))
        a = Api(store)
        self.assertNotIn("error", a.save_entry(MONTH[0], "2026-12"))
        return a

    def test_folder_is_created(self):
        out = self.tmp / "new" / "Worklogs"
        res = self.api(out).export("2026-12")
        self.assertIn("path", res, res)
        self.assertTrue(Path(res["path"]).exists())

    def test_blocked_folder_explains_how_to_fix(self):
        a = self.api(self.tmp / "out")
        for platform, words in (("darwin", "Privacy & Security > Files and Folders"),
                                ("win32", "Controlled folder access"), ("linux", "different export folder")):
            with mock.patch.object(Path, "mkdir", side_effect=PermissionError(13, "denied")), \
                    mock.patch.object(api_mod.sys, "platform", platform):
                res = a.export("2026-12")
            self.assertIn("isn't allowed to save in", res.get("error", ""), platform)
            self.assertIn(words, res["error"], platform)
            self.assertNotIn("unexpected", res["error"])

    def test_blank_folder(self):
        res = self.api("").export("2026-12")
        self.assertIn("Choose an export folder", res.get("error", ""))

    @unittest.skipIf(os.name == "nt" or (hasattr(os, "geteuid") and os.geteuid() == 0),
                     "folder permissions can't be tested here")
    def test_read_only_folder(self):
        out = self.tmp / "ro"
        out.mkdir()
        out.chmod(0o500)
        try:
            res = self.api(out).export("2026-12")
        finally:
            out.chmod(0o700)
        self.assertIn("isn't allowed to save in", res.get("error", ""))


if __name__ == "__main__":
    unittest.main()

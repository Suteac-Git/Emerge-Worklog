"""'Start from a recent day' on Daily Entry.
Run from the app folder:  python -m unittest discover -s tests -t . -v
"""
import copy
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from worklog import core  # noqa: E402
from worklog.api import Api  # noqa: E402
from worklog.storage import Store  # noqa: E402
from tests.fixture import CONTINUE_REST, HOME, MONTH, SETTINGS  # noqa: E402


class RecentDays(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = Path(tempfile.mkdtemp())
        store = Store(cls.tmp / "data")
        store.settings = dict(copy.deepcopy(SETTINGS), export_dir=str(cls.tmp / "out"))
        cls.api = Api(store)
        nxt = None
        for item in MONTH:
            res = cls.api.save_entry(dict(nxt, **CONTINUE_REST) if item == "CONTINUE" else item, "2026-12")
            nxt = res["next"]
        cls.recent = cls.api.month_view("2026-12")["recent"]

    @classmethod
    def tearDownClass(cls):
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def test_newest_first_and_only_day_starts(self):
        # school4's afternoon row starts at school3, so it isn't offered on its own.
        self.assertEqual([t["school"] for t in self.recent], ["school2", "school1", "school4", "school5", "school3", "school2"])
        self.assertTrue(all(t["dep_from"] == HOME for t in self.recent))
        self.assertEqual(self.recent[0]["last_date"], "2026-12-09")

    def test_no_dates_or_activities_are_copied(self):
        for t in self.recent:
            self.assertNotIn("date", t)
            self.assertNotIn("activities", t)
            self.assertNotIn("id", t)

    def test_same_pattern_listed_once(self):
        e = dict(MONTH[0], date="2026-12-10")
        self.api.save_entry(e, "2026-12")
        recent = self.api.month_view("2026-12")["recent"]
        self.assertEqual(sum(t["school"] == "school2" and t["begin"] == 9 * 60 and t["end"] == 16 * 60 + 15
                             for t in recent), 1)
        self.assertEqual(recent[0]["last_date"], "2026-12-10")

    def test_limit(self):
        rows = [dict(core.blank_entry(), school=f"s{i}", dep_from="H", date=f"2026-12-{i + 1:02d}") for i in range(10)]
        self.assertEqual(len(core.recent_patterns(rows, "H", limit=6)), 6)


if __name__ == "__main__":
    unittest.main()

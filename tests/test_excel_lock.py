"""The exported spreadsheet is frozen: the CEO wants this exact layout.

These tests record everything about an export (every cell's value, formula,
number format and style, row heights, column widths, merges, print setup) and
the template's exact bytes, and fail if any of it changes. That includes
changes nobody meant to make, such as an openpyxl upgrade or a refactor.

Only when an Excel change has been expressly asked for, re-record with:
    UPDATE_EXCEL_SNAPSHOT=1 python -m unittest tests.test_excel_lock
and commit tests/excel_snapshot.json together with that change.

Run from the app folder:  python -m unittest discover -s tests -t . -v
"""
import copy
import hashlib
import json
import os
import shutil
import sys
import tempfile
import unittest
from datetime import date, datetime, time
from pathlib import Path

import openpyxl
from openpyxl.xml.functions import tostring
from xml.etree.ElementTree import canonicalize

APP = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(APP))

from worklog.api import Api  # noqa: E402
from worklog.storage import Store  # noqa: E402
from tests.fixture import CONTINUE_REST, HOME, MONTH, SETTINGS, acts  # noqa: E402

TEMPLATE = APP / "worklog" / "assets" / "template.xlsx"
SNAPSHOT = Path(__file__).resolve().parent / "excel_snapshot.json"
UPDATE = bool(os.environ.get("UPDATE_EXCEL_SNAPSHOT"))
DETAIL_ROWS = 50   # cell-by-cell detail; rows below are checked by fingerprint


def _value(v):
    if isinstance(v, (datetime, date, time)):
        return v.isoformat()
    return v


def _xml(obj) -> str:
    """Canonical XML (C14N), so the result is the same whichever XML library
    openpyxl uses (lxml writes <a/>, the built-in one writes <a />)."""
    return canonicalize(tostring(obj.to_tree()))


def _style(cell) -> str:
    parts = [_xml(x).encode() for x in (cell.font, cell.border, cell.fill, cell.alignment, cell.protection)]
    parts.append(cell.number_format.encode())
    return hashlib.sha256(b"|".join(parts)).hexdigest()[:16]


def dump_sheet(ws) -> dict:
    """Everything about a worksheet that the CEO would see or print."""
    cells, rest = {}, hashlib.sha256()
    for row in ws.iter_rows(min_row=1, max_row=ws.max_row, min_col=1, max_col=18):
        for c in row:
            item = [_value(c.value), c.number_format, _style(c)]
            if c.row <= DETAIL_ROWS:
                cells[c.coordinate] = item
            else:   # the template is formatted far below the data; fingerprint that part
                rest.update(json.dumps([c.coordinate, *item], default=str).encode())
    return {
        "title": ws.title,
        "max_row": ws.max_row,
        "cells": cells,
        "rows_below_fingerprint": rest.hexdigest(),
        "row_heights": {str(r): d.height for r, d in sorted(ws.row_dimensions.items()) if d.height is not None},
        "col_widths": {k: d.width for k, d in sorted(ws.column_dimensions.items())},
        "merged": sorted(str(m) for m in ws.merged_cells.ranges),
        "freeze_panes": ws.freeze_panes,
        "print_title_rows": ws.print_title_rows,
        "print_area": ws.print_area,
        "orientation": ws.page_setup.orientation,
        "paper_size": ws.page_setup.paperSize,
        "fit_to_page": ws.sheet_properties.pageSetUpPr.fitToPage if ws.sheet_properties.pageSetUpPr else None,
        "fit_to_width": ws.page_setup.fitToWidth,
        "fit_to_height": ws.page_setup.fitToHeight,
        "margins": _xml(ws.page_margins),
    }


def _api(tmp: Path) -> Api:
    store = Store(tmp / "data")
    store.settings = dict(copy.deepcopy(SETTINGS), export_dir=str(tmp / "out"))
    return Api(store)


def export_fixture_month(tmp: Path) -> Path:
    """The anonymized December 2026 month, including a two-school day."""
    api = _api(tmp)
    nxt = None
    for item in MONTH:
        raw = dict(nxt, **CONTINUE_REST) if item == "CONTINUE" else item
        res = api.save_entry(raw, "2026-12")
        assert "error" not in res, res
        nxt = res["next"]
    # A work-from-home row and a long activities cell (taller row).
    res = api.save_entry(dict(date="2026-12-10", school="school1", wfh=True, dep_time="8:00 AM", dep_from=HOME,
                              arr_time="8:00 AM", begin="8:00 AM", end="12:00 PM", ret_dep="12:00 PM",
                              ret_arr="12:00 PM", ret_where=HOME, activities=acts(30)), "2026-12")
    assert "error" not in res, res
    res = api.export("2026-12")
    assert "error" not in res, res
    return Path(res["path"])


def export_long_month(tmp: Path) -> Path:
    """30 rows: rows are inserted and the totals block moves down."""
    api = _api(tmp)
    for i in range(30):
        res = api.save_entry(dict(
            date=f"2026-11-{1 + i % 28:02d}", school="school1", dep_time="8:00 AM", dep_from=HOME,
            arr_time="8:15 AM", miles_out=6, begin="8:15 AM", end="3:00 PM", ret_dep="3:00 PM",
            ret_arr="3:15 PM", ret_where=HOME, miles_ret=6, activities=acts(2)), "2026-11")
        assert "error" not in res, res
    res = api.export("2026-11")
    assert "error" not in res, res
    return Path(res["path"])


def current() -> dict:
    tmp = Path(tempfile.mkdtemp())
    try:
        return {
            "template_sha256": hashlib.sha256(TEMPLATE.read_bytes()).hexdigest(),
            "template": dump_sheet(openpyxl.load_workbook(TEMPLATE).active),
            "december_2026": dump_sheet(openpyxl.load_workbook(export_fixture_month(tmp / "a")).active),
            "long_month": dump_sheet(openpyxl.load_workbook(export_long_month(tmp / "b")).active),
        }
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


class ExcelIsFrozen(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.got = json.loads(json.dumps(current()))   # same types as the stored JSON
        if UPDATE:
            SNAPSHOT.write_text(json.dumps(cls.got, sort_keys=True, indent=0) + "\n", encoding="utf-8")
        cls.want = json.loads(SNAPSHOT.read_text(encoding="utf-8"))

    def test_template_file_unchanged(self):
        self.assertEqual(self.got["template_sha256"], self.want["template_sha256"],
                         "worklog/assets/template.xlsx changed. The spreadsheet is frozen unless a change "
                         "was expressly asked for (see this file's docstring).")

    def _compare(self, key):
        got, want = self.got[key], self.want[key]
        for k in sorted(set(got) | set(want)):
            if k == "cells":
                continue
            self.assertEqual(got.get(k), want.get(k), f"{key}: sheet setting '{k}' changed")
        diffs = [f"{ref}: {want['cells'].get(ref)} -> {got['cells'].get(ref)}"
                 for ref in sorted(set(got["cells"]) | set(want["cells"]))
                 if got["cells"].get(ref) != want["cells"].get(ref)]
        self.assertFalse(diffs, f"{key}: {len(diffs)} cells changed (value, number format, style):\n"
                         + "\n".join(diffs[:40]))

    def test_template_contents_unchanged(self):
        self._compare("template")

    def test_export_unchanged(self):
        self._compare("december_2026")

    def test_long_month_export_unchanged(self):
        self._compare("long_month")


if __name__ == "__main__":
    unittest.main()

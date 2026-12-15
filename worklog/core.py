"""Business rules for the Emerge worklog.

Everything that affects payroll numbers lives here so the UI preview and the
.xlsx export always agree. Times are stored as minutes after midnight (int).
"""
from __future__ import annotations

import calendar
import math
import re
import uuid
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

SHEET_ROWS = 25            # data rows 7..31 in the reference workbook; more are inserted as needed
FIRST_ROW = 7
NA = "N/A"

TIME_FIELDS = ("dep_time", "arr_time", "begin", "end", "ret_dep", "ret_arr")

# Fresh-install defaults: blank, so each person enters their own name and
# schools on first run. An optional worklog/assets/defaults.local.json
# (git-ignored) pre-fills them for one person's build.
DEFAULT_SETTINGS = {
    "company": "Emerge Consulting Group",
    "rate": 0.76,
    "home_location": "Home",
    "schools": [],
    "extra_locations": [],
    "distances": [],
    "employees": [{"id": "employee", "first": "", "last": "", "short": ""}],
    "active_employee": "employee",
    "export_dir": "",
}


def needs_setup(settings: dict) -> bool:
    e = employee(settings)
    return not (e.get("first") and e.get("last") and settings.get("schools"))

LOCAL_DEFAULTS = "defaults.local.json"


def default_settings() -> dict:
    """Placeholder defaults, overridden by the local (git-ignored) defaults file."""
    import copy
    import json
    import sys
    from pathlib import Path
    s = copy.deepcopy(DEFAULT_SETTINGS)
    candidates = [Path(__file__).resolve().parent / "assets" / LOCAL_DEFAULTS]
    if getattr(sys, "_MEIPASS", None):   # inside the built .exe
        candidates.insert(0, Path(sys._MEIPASS) / "worklog" / "assets" / LOCAL_DEFAULTS)
    for p in candidates:
        if p.exists():
            s.update(json.loads(p.read_text(encoding="utf-8")))
            break
    return s


# ---------------------------------------------------------------- rounding --

def round_quarter(minutes: int | None) -> int | None:
    """Nearest quarter hour (:00/:15/:30/:45). 7 min rounds down, 8 rounds up."""
    if minutes is None:
        return None
    return ((int(minutes) + 7) // 15) * 15 % (24 * 60)


def round_miles_up(value) -> int | None:
    """Miles always round UP to a whole mile. Blank stays blank."""
    if value is None or value == "":
        return None
    if value == NA:
        return NA
    return int(math.ceil(float(value) - 1e-9))


def money(value: float) -> float:
    """Excel ROUND(x, 2): half away from zero."""
    return float(Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


# ------------------------------------------------------------- formatting --

def fmt_time(minutes: int | None) -> str:
    """'h:mm AM/PM' like the sheet's [$-409]h:mm AM/PM."""
    if minutes is None:
        return ""
    h, m = divmod(int(minutes), 60)
    suffix = "AM" if h < 12 else "PM"
    h12 = h % 12 or 12
    return f"{h12}:{m:02d} {suffix}"


def fmt_hours(minutes) -> str:
    """'[h]:mm' duration. Negative shows as Excel would (#####)."""
    if minutes is None:
        return ""
    if minutes == NA:
        return NA
    if minutes < 0:
        return "#####"
    h, m = divmod(math.floor(minutes + 1e-9), 60)   # Excel drops leftover seconds
    return f"{h}:{m:02d}"


def fmt_date_sheet(iso: str) -> str:
    """'mm-dd-yy' like the sheet."""
    if not iso:
        return ""
    y, mo, d = (int(x) for x in iso.split("-"))
    return f"{mo:02d}-{d:02d}-{y % 100:02d}"


TIME_RE = re.compile(r"^\s*(\d{1,2})(?:[:.]?(\d{2}))?\s*([ap])?\.?m?\.?\s*$", re.I)


def parse_time(text, prev: int | None = None, rounded: bool = True) -> int | None:
    """Parse '8', '815', '8:15', '8:15p', '20:15', '8:15 PM'. Rounded to :15
    unless rounded=False (used by import to report what it rounded).

    Without AM/PM, picks the reading closest after `prev` (the previous time in
    the day). With no `prev`, 6-11 is AM and 12-5 is PM.
    """
    round_quarter = globals()["round_quarter"] if rounded else (lambda m: m % (24 * 60))
    if text is None:
        return None
    if isinstance(text, int):
        return round_quarter(text)
    s = str(text).strip()
    if not s:
        return None
    m = TIME_RE.match(s)
    if not m:
        raise ValueError(f"'{s}' isn't a time. Try 8:15 AM or 815a.")
    h = int(m.group(1))
    mins = int(m.group(2) or 0)
    if mins > 59 or h > 23:
        raise ValueError(f"'{s}' isn't a time.")
    mer = (m.group(3) or "").lower()
    if mer:
        if h < 1 or h > 12:
            raise ValueError(f"'{s}' isn't a valid 12-hour time.")
        h = h % 12 + (12 if mer == "p" else 0)
        return round_quarter(h * 60 + mins)
    if h == 0 or h > 12:
        return round_quarter(h * 60 + mins)
    am = (h % 12) * 60 + mins
    pm = am + 12 * 60
    if prev is not None:
        return round_quarter(am if am >= prev else pm)
    return round_quarter(am if 6 <= h <= 11 else pm)


# ------------------------------------------------------------- locations --

def school_location(settings: dict, school: str) -> str:
    for s in settings["schools"]:
        if s["name"] == school:
            return s["location"]
    return ""


def all_locations(settings: dict) -> list[str]:
    seen, out = set(), []
    for loc in [settings["home_location"], *(s["location"] for s in settings["schools"]),
                *settings.get("extra_locations", [])]:
        if loc and loc not in seen:
            seen.add(loc)
            out.append(loc)
    return out


def lookup_miles(settings: dict, a: str, b: str) -> int | None:
    """One-way miles between two locations (either direction). None if unknown."""
    if not a or not b:
        return None
    if a == b:
        return 0
    for d in settings["distances"]:
        if {d["a"], d["b"]} == {a, b}:
            return round_miles_up(d["miles"])
    return None


def set_distance(settings: dict, a: str, b: str, miles) -> None:
    miles = round_miles_up(miles)
    for d in settings["distances"]:
        if {d["a"], d["b"]} == {a, b}:
            d["miles"] = miles
            return
    settings["distances"].append({"a": a, "b": b, "miles": miles})


# ----------------------------------------------------------------- months --

def month_bounds(month: str) -> tuple[date, date]:
    y, m = (int(x) for x in month.split("-"))
    return date(y, m, 1), date(y, m, calendar.monthrange(y, m)[1])


def month_title(month: str) -> str:
    y, m = (int(x) for x in month.split("-"))
    return f"{calendar.month_name[m]} {y}"


def employee(settings: dict, emp_id: str | None = None) -> dict:
    emp_id = emp_id or settings.get("active_employee")
    for e in settings["employees"]:
        if e["id"] == emp_id:
            return e
    return settings["employees"][0]


def export_filename(settings: dict, month: str, emp_id: str | None = None) -> str:
    e = employee(settings, emp_id)
    return f"Work Log {e['first']} {e['last']} {month_title(month)}.xlsx"


# ---------------------------------------------------------------- entries --

def new_id() -> str:
    return uuid.uuid4().hex[:12]


def blank_entry() -> dict:
    return {
        "id": "", "sheet_month": "", "employee_id": "", "date": "", "school": "",
        "dep_time": None, "dep_from": "", "arr_time": None, "arr_where": "",
        "miles_out": None, "begin": None, "activities": "", "end": None,
        "ret_dep": None, "ret_from": "", "ret_arr": None, "ret_where": "",
        "miles_ret": None, "no_travel": False, "wfh": False,
    }


def normalize_entry(raw: dict, settings: dict) -> dict:
    """Clean an entry from the UI: parse/round times, round miles up, fill
    derivable fields. Raises ValueError with a friendly message."""
    e = blank_entry()
    e.update({k: raw.get(k, e[k]) for k in e})
    e["school"] = (e["school"] or "").strip()
    e["activities"] = (e["activities"] or "").strip()
    e["no_travel"] = bool(e["no_travel"])

    prev = None
    order = ("dep_time", "arr_time", "begin", "end", "ret_dep", "ret_arr")
    for f in order:
        val = e[f]
        try:
            e[f] = parse_time(val, prev) if not isinstance(val, int) else round_quarter(val)
        except ValueError as ex:
            raise ValueError(f"{FIELD_LABELS[f]}: {ex}") from None
        if e[f] is not None:
            prev = e[f]

    # Work from home: the school is who you worked for; the place is home.
    home = settings.get("home_location", "")
    e["wfh"] = bool(e["wfh"]) or bool(home and e["arr_where"] == home)
    if e["wfh"]:
        e["no_travel"] = False
        e["arr_where"] = home
        e["ret_from"] = home
    if not e["arr_where"] and e["school"]:
        e["arr_where"] = school_location(settings, e["school"])
    if not e["ret_from"]:
        e["ret_from"] = e["arr_where"]

    e["miles_out"] = _clean_miles(e["miles_out"], "Miles (outbound)")
    e["miles_ret"] = _clean_miles(e["miles_ret"], "Miles (return)")
    if e["no_travel"]:
        e["miles_ret"] = NA
    elif e["miles_ret"] == NA:
        e["no_travel"] = True
    return e


def same_place(a: str, b: str) -> bool:
    """A leg that doesn't go anywhere (e.g. home to home) has no miles."""
    return bool(a) and a == b


def _clean_miles(v, label):
    if v is None or v == "":
        return None
    if isinstance(v, str) and v.strip().upper() == NA:
        return NA
    try:
        f = float(v)
    except (TypeError, ValueError):
        raise ValueError(f"{label}: '{v}' isn't a number.") from None
    if f < 0:
        raise ValueError(f"{label} can't be negative.")
    return round_miles_up(f)


PLACE_LABELS = {
    "dep_from": "Departed From", "arr_where": "Arrived Where",
    "ret_from": "Departed From (return)", "ret_where": "Arrived Where (return)",
}

FIELD_LABELS = {
    "dep_time": "Time departed", "arr_time": "Time arrived", "begin": "Began work",
    "end": "Ended work", "ret_dep": "Departed (return)", "ret_arr": "Arrived (return)",
}


def sort_entries(entries: list[dict]) -> list[dict]:
    def key(e):
        t = next((e[f] for f in TIME_FIELDS if e.get(f) is not None), 0)
        return (e.get("date") or "", t, e.get("created", ""))
    return sorted(entries, key=key)


def draft_next(entry: dict, settings: dict, wfh: bool = False) -> dict:
    """Start the next row on a multi-stop day (rule 6): the outbound leg repeats
    this row's return leg with the same times and blank miles.

    wfh=True starts a work-from-home row after heading home: same school by
    default, and the place is home."""
    nxt = blank_entry()
    home = settings["home_location"]
    loc = home if wfh else entry.get("ret_where", "")
    if wfh:
        school = entry.get("school", "")
    else:
        school = next((s["name"] for s in settings["schools"] if s["location"] == loc), "")
    nxt.update({
        "sheet_month": entry.get("sheet_month", ""), "employee_id": entry.get("employee_id", ""),
        "date": entry.get("date", ""), "school": school,
        "dep_time": entry.get("ret_dep"), "dep_from": entry.get("ret_from", ""),
        "arr_time": entry.get("ret_arr"), "arr_where": loc,
        "miles_out": None, "begin": entry.get("ret_arr"),
        "ret_from": loc, "ret_where": home, "wfh": wfh,
        "chained": True,
    })
    return nxt


PATTERN_FIELDS = ("school", "dep_time", "dep_from", "arr_time", "arr_where", "miles_out", "begin", "end",
                  "ret_dep", "ret_from", "ret_arr", "ret_where", "miles_ret", "wfh", "no_travel")


def recent_patterns(entries: list[dict], home: str, limit: int = 6) -> list[dict]:
    """The most recent distinct days to start a new entry from: rows that
    start at home (a day's first row), newest first, without date or
    activities. Same school, places and times count as the same pattern."""
    seen, out = set(), []
    rows = sorted(entries, key=lambda e: (e.get("date") or "", e.get("created") or ""), reverse=True)
    for e in rows:
        if not e.get("school") or e.get("dep_from") != home:
            continue
        key = tuple(e.get(f) for f in PATTERN_FIELDS)
        if key in seen:
            continue
        seen.add(key)
        out.append({f: e.get(f) for f in PATTERN_FIELDS} | {"last_date": e.get("date", "")})
        if len(out) >= limit:
            break
    return out


# ------------------------------------------------------------ calculation --

def _t(v):
    return 0 if v is None else v


def row_travel(e: dict):
    """Q = IF(P="N/A","N/A", N-L+F-D). Blank cells count as 0 like Excel."""
    if e.get("miles_ret") == NA:
        return NA
    return _t(e.get("ret_arr")) - _t(e.get("ret_dep")) + _t(e.get("arr_time")) - _t(e.get("dep_time"))


def row_work(e: dict):
    """R = K-I."""
    return _t(e.get("end")) - _t(e.get("begin"))


def _num(v):
    return v if isinstance(v, (int, float)) and not isinstance(v, bool) else 0


def compute_month(entries: list[dict], settings: dict, month: str) -> dict:
    """Mirror of the workbook's formulas, row by row, in sheet order."""
    rows = sort_entries(entries)
    out_rows = []
    for i, e in enumerate(rows):
        out_rows.append({"entry": e, "sheet_row": FIRST_ROW + i,
                         "travel": row_travel(e), "work": row_work(e)})

    miles = sum(_num(r["entry"].get("miles_out")) + _num(r["entry"].get("miles_ret"))
                for r in out_rows)
    rate = float(settings["rate"])
    travel = sum(_num(r["travel"]) for r in out_rows)
    work = sum(_num(r["work"]) for r in out_rows)
    grand = travel + work
    # Total Work Days counts dates, not rows: a two-school day is one work day.
    days = len({r["entry"].get("date") for r in out_rows if r["entry"].get("date")})
    avg = grand / days if days else None
    start, end = month_bounds(month)
    return {
        "rows": out_rows, "miles": miles, "rate": rate, "dollars": money(miles * rate),
        "travel": travel, "work": work, "grand": grand, "days": days, "row_count": len(out_rows), "avg": avg,
        "start": start.isoformat(), "end": end.isoformat(),
    }


# --------------------------------------------------------------- warnings --

def entry_warnings(e: dict, settings: dict, month: str, siblings: list[dict] | None = None) -> list[str]:
    w = []
    start, end = month_bounds(month)
    if not e.get("date"):
        w.append("No date.")
    else:
        d = date.fromisoformat(e["date"])
        if not (start <= d <= end):
            w.append(f"Date {d.month}/{d.day}/{d.year} is outside {month_title(month)}.")
    names = [s["name"] for s in settings["schools"]]
    if not e.get("school"):
        w.append("No school selected.")
    elif e["school"] not in names:
        w.append(f"School '{e['school']}' isn't in your school list. Check the exact name.")

    travel = e.get("miles_ret") != NA
    need = ("dep_time", "arr_time", "begin", "end", "ret_dep", "ret_arr") if travel else ("begin", "end")
    missing = [FIELD_LABELS[f] for f in need if e.get(f) is None]
    if travel:
        missing += [label for f, label in PLACE_LABELS.items() if not (e.get(f) or "").strip()]
        known = set(all_locations(settings))
        odd = sorted({e[f] for f in PLACE_LABELS if (e.get(f) or "").strip() and e[f] not in known})
        for place in odd:
            w.append(f"\"{place}\" isn't one of your locations (Settings). Check the place columns on this row.")
    if missing:
        w.append("Missing: " + ", ".join(missing) + ".")

    def before(a, b, msg):
        if e.get(a) is not None and e.get(b) is not None and e[a] > e[b]:
            w.append(msg)
    if travel:
        before("dep_time", "arr_time", "Arrived before departing on the way out.")
        before("arr_time", "begin", "Work began before arriving.")
        before("end", "ret_dep", "Departed before work ended.")
        before("ret_dep", "ret_arr", "Arrived before departing on the return.")
    if e.get("begin") is not None and e.get("end") is not None and e["end"] <= e["begin"]:
        w.append("Ended work at or before it began.")

    if travel:
        if e.get("miles_ret") is None and not same_place(e.get("ret_from"), e.get("ret_where")):
            w.append("Return miles are blank.")
        chained = _is_chained(e, siblings or [])
        if e.get("miles_out") is None and not chained and not same_place(e.get("dep_from"), e.get("arr_where")):
            w.append("Outbound miles are blank.")
        if chained and e.get("miles_out"):
            w.append("Outbound leg was already counted on the previous row; miles should be blank.")
        if e.get("ret_where") and e["ret_where"] != settings["home_location"] and siblings is not None:
            if not any(_same_leg(e, s) for s in siblings if s is not e):
                w.append(f"Next stop is {e['ret_where']} but there's no row for it on this date yet.")
    return w


def _same_leg(prev: dict, nxt: dict) -> bool:
    """nxt's outbound leg repeats prev's return leg (rule 6)."""
    return (prev.get("date") == nxt.get("date")
            and prev.get("ret_from") == nxt.get("dep_from")
            and prev.get("ret_where") == nxt.get("arr_where")
            and prev.get("ret_dep") == nxt.get("dep_time"))


def _is_chained(e: dict, siblings: list[dict]) -> bool:
    return bool(e.get("dep_from")) and any(_same_leg(s, e) for s in siblings if s is not e)


def extra_rows(count: int) -> int:
    """Rows inserted above the totals block when a month has more than 25 rows."""
    return max(0, count - SHEET_ROWS)


def layout(count: int) -> dict:
    """Sheet row numbers for a month with `count` data rows. With 25 or fewer
    this is exactly the reference layout (data 7-31, totals 32-36)."""
    n = extra_rows(count)
    last = FIRST_ROW + SHEET_ROWS - 1 + n
    return {"extra": n, "last_data": last, "totals": last + 1, "dollars": last + 2,
            "grand": last + 3, "avg": last + 5}


def month_warnings(entries: list[dict], settings: dict) -> list[dict]:
    """Sheet-level problems. level 'block' prevents export."""
    e = employee(settings)
    if not (e.get("first", "").strip() and e.get("last", "").strip()):
        return [{"level": "block", "text": "Add your first and last name in Settings before exporting."}]
    return []

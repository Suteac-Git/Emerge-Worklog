"""Emerge Worklog desktop app. Double-click the built .exe, or run:  python main.py"""
import json
import os
import sys
import threading
import time
import traceback
from datetime import datetime
from pathlib import Path

from worklog.storage import APP_NAME, data_path

DATA_DIR = data_path()   # Windows %APPDATA%, Mac ~/Library/Application Support


def resource(*parts) -> str:
    base = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    return str(base.joinpath(*parts))


def unblock_own_files() -> int:
    """Safety net for folder builds: files extracted from a downloaded ZIP carry
    Windows' "came from the internet" mark, and .NET refuses to load marked
    DLLs. Only the app's own bundled files (sys._MEIPASS) are touched, never
    the folder the .exe sits in. The single-file release unpacks to a fresh
    temp folder without marks, so this is a no-op there."""
    bundle = getattr(sys, "_MEIPASS", None)
    if sys.platform != "win32" or not bundle:
        return 0
    count = 0
    for root, _dirs, files in os.walk(bundle):
        for name in files:
            try:
                os.remove(os.path.join(root, name) + ":Zone.Identifier")
                count += 1
            except OSError:
                pass   # not marked
    return count


def log_error(text: str):
    from worklog.storage import append_error_log
    return append_error_log(DATA_DIR, "startup", text)


def linux_package(lib: str) -> str:
    """Ubuntu's package for a library (same rule as linux/install.sh):
    libfoo.so.2 -> libfoo2, libfoo-1.so.3 -> libfoo-1-3, lowercase. Checks
    Ubuntu's package list, which also catches 24.04's "t64" renames."""
    import re
    import shutil
    import subprocess
    name, _, rest = lib.partition(".so")
    ver = rest.lstrip(".").split(".")[0]
    pkg = name if not ver else (f"{name}-{ver}" if re.search(r"\d$", name) else f"{name}{ver}")
    pkg = pkg.lower()
    if shutil.which("apt-cache"):
        for cand in (pkg, pkg + "t64"):
            try:
                if subprocess.run(["apt-cache", "show", cand], capture_output=True, timeout=20).returncode == 0:
                    return cand
            except (OSError, subprocess.SubprocessError):
                break
    return pkg


def show_startup_error(exc: BaseException) -> None:
    details = traceback.format_exc()
    log = log_error(details)
    if "Python.Runtime" in details or "clr_loader" in details:
        steps = ("Windows is blocking the app's files because they were downloaded from the internet.\n\n"
                 "Download the newest Emerge Worklog.exe from the Releases page and run that instead.")
    elif sys.platform == "darwin":
        steps = ("Try downloading the newest Mac version from the Releases page. If it keeps happening, "
                 "send this message to whoever supports the app.")
    elif sys.platform.startswith("linux"):
        import re
        libs = sorted(set(re.findall(r"(lib[\w.+-]+\.so[\w.]*): cannot open shared object file", details)))
        if libs:
            pkgs = " ".join(dict.fromkeys(linux_package(l) for l in libs))
            steps = (f"A system library is missing: {', '.join(libs)}.\n\nOpen a terminal and run:\n"
                     f"sudo apt install {pkgs}\nthen open the app again.")
        else:
            steps = ("A system library may be missing. Run the installer again (bash install.sh): it lists "
                     "anything missing and the command to install it. If it keeps happening, send this "
                     "message to whoever supports the app.")
    else:
        steps = ("If this keeps happening, install the Microsoft Edge WebView2 Runtime "
                 "(search for \"WebView2 Runtime\" on microsoft.com), then try again.")
    where = f"\n\nDetails were saved to:\n{log}" if log else ""
    show_message(f"Emerge Worklog couldn't start.\n\n{steps}{where}\n\nError: {exc}")


def show_message(message: str, error: bool = True) -> None:
    """A native message box, shown before (or without) the app's window."""
    try:
        if sys.platform == "win32":
            import ctypes
            icon = 0x10 if error else 0x40   # MB_ICONERROR / MB_ICONINFORMATION
            ctypes.windll.user32.MessageBoxW(None, message, APP_NAME, icon)
        elif sys.platform == "darwin":
            import subprocess
            quoted = message.replace("\\", "\\\\").replace('"', '\\"')
            kind = " as critical" if error else ""
            subprocess.run(["osascript", "-e", f'display alert "{APP_NAME}" message "{quoted}"{kind}'],
                           timeout=600)
        else:
            import shutil
            import subprocess
            if shutil.which("zenity"):
                subprocess.run(["zenity", "--error" if error else "--info", "--title", APP_NAME, "--no-markup",
                                "--text", message], timeout=600)
            elif shutil.which("kdialog"):
                subprocess.run(["kdialog", "--title", APP_NAME, "--error" if error else "--msgbox", message],
                               timeout=600)
            else:
                raise OSError("no dialog")
    except Exception:
        print(message, file=sys.stderr)


def self_test(api, window, out: Path) -> None:
    """WORKLOG_SELFTEST=<file>: prove a built .exe works end to end (save an
    entry, export, load the UI), write the result as JSON, then close."""
    result = {"unblocked": UNBLOCKED, "bundle": getattr(sys, "_MEIPASS", None)}
    try:
        api.save_settings({"employees": [{"id": "employee", "first": "Self", "last": "Test", "short": "Self"}],
                           "schools": [{"name": "schoolA", "location": "schoolA_location"}],
                           "export_dir": str(out.parent / "export")})
        month = datetime.now().strftime("%Y-%m")
        saved = api.save_entry(dict(date=f"{month}-01", school="schoolA", dep_time="8:00 AM", dep_from="Home",
                                    arr_time="8:30 AM", miles_out=5, begin="8:30 AM", end="3:00 PM",
                                    ret_dep="3:00 PM", ret_arr="3:30 PM", ret_where="Home", miles_ret=5,
                                    activities="activity1"), month)
        result["saved"] = "error" not in saved
        exp = api.export(month)
        result["export"] = exp.get("path") or exp.get("error")
        result["export_ok"] = bool(exp.get("path")) and Path(exp["path"]).exists()
        # Slow machines (GitHub's Intel Macs have no graphics card) can take
        # longer than pywebview's own 20 s limit to show the page, so wait here
        # first and record how long each step took.
        t0 = time.monotonic()
        result["window_shown"] = window.events.shown.wait(180)
        result["page_loaded"] = window.events.loaded.wait(180)
        ready = getattr(window.events, "_pywebviewready", None)   # pywebview internal; may be renamed
        result["bridge_ready"] = ready.wait(180) if ready else None
        result["seconds_to_ready"] = round(time.monotonic() - t0, 1)
        for _ in range(60):
            if window.evaluate_js("typeof S !== 'undefined' && !!S.mv"):
                result["ui_loaded"] = True
                break
            time.sleep(0.5)
        else:
            result["ui_loaded"] = False
    except Exception:
        result["error"] = traceback.format_exc()
    out.write_text(json.dumps(result, indent=2), encoding="utf-8")
    window.destroy()


UNBLOCKED = 0


def linux_web_view_setup() -> None:
    """Ubuntu 24.04+ blocks the sandbox that Qt's built-in browser engine
    (Chromium) uses, so apps that bundle it can fail to open. The app only ever
    shows its own built-in screens, never websites, so turning that sandbox
    off costs nothing. Must run before Qt loads. WORKLOG_KEEP_SANDBOX=1 skips
    this (used by the build to check whether the problem is real)."""
    if not sys.platform.startswith("linux") or os.environ.get("WORKLOG_KEEP_SANDBOX"):
        return
    os.environ.setdefault("QTWEBENGINE_DISABLE_SANDBOX", "1")
    flags = os.environ.get("QTWEBENGINE_CHROMIUM_FLAGS", "")
    if "--no-sandbox" not in flags.split():
        os.environ["QTWEBENGINE_CHROMIUM_FLAGS"] = (flags + " --no-sandbox").strip()


def main():
    global UNBLOCKED
    UNBLOCKED = unblock_own_files()
    linux_web_view_setup()
    from worklog.storage import AlreadyRunning, InstanceLock
    try:
        lock = InstanceLock(DATA_DIR)   # held until the app closes
    except AlreadyRunning:
        show_message("Emerge Worklog is already open. Look for its window: it may be minimized or behind "
                     "another window.\n\nOnly one copy can be open at a time, so your entries are never "
                     "saved over by another window.", error=False)
        return
    import webview
    from worklog.api import Api

    api = Api()
    window = webview.create_window(
        APP_NAME, resource("ui", "index.html"), js_api=api,
        width=1440, height=920, min_size=(960, 600), background_color="#f4f6fa",
        maximized=True,
    )
    api._bind(window)
    test_out = os.environ.get("WORKLOG_SELFTEST")
    func = (lambda: threading.Thread(target=self_test, args=(api, window, Path(test_out)), daemon=True).start()) \
        if test_out else None
    # Linux: use the Qt web view bundled with the app, so it doesn't depend on
    # which GTK/WebKit packages the PC happens to have.
    gui = "qt" if sys.platform.startswith("linux") else None
    # No browser cache between runs: a kept cache made updated versions show the
    # previous version's screens. All data is saved by the app, not the browser.
    remove_old_browser_cache()
    try:
        webview.start(func, gui=gui, debug=bool(os.environ.get("WORKLOG_DEBUG")), private_mode=True)
    finally:
        lock.release()


def remove_old_browser_cache() -> None:
    """Delete the browser cache folder older versions kept (data/webview)."""
    import shutil
    old = DATA_DIR / "webview"
    if old.is_dir():
        shutil.rmtree(old, ignore_errors=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # anything that stops the app from opening
        show_startup_error(exc)
        sys.exit(1)

"""Opens applications in a visible, pre-filled browser on this PC (LOCAL_MODE).

Playwright objects belong to the thread that made them, so each user gets one
worker thread that owns their browser and takes jobs from a queue. Every job
opens in its own tab. Nothing here clicks Submit.
"""
from __future__ import annotations

import queue
import threading
from pathlib import Path

from ..config import settings
from ..database import SessionLocal
from ..models import Application
from . import pipeline  # noqa: F401  (puts the repo root on sys.path)

from src import applier  # noqa: E402

_lock = threading.Lock()
_queues: dict[int, queue.Queue] = {}


def open_application(app_id: int, user_id: int, url: str, resume: str, cv_label: str,
                     contact: dict) -> None:
    job = (app_id, url, resume if resume and Path(resume).is_file() else None, cv_label, contact)
    with _lock:
        q = _queues.get(user_id)
        if q is None:
            q = _queues[user_id] = queue.Queue()
            q.put(job)
            threading.Thread(target=_worker, args=(user_id, q), daemon=True).start()
        else:
            q.put(job)


def _record(app_id: int, state: str, note: str) -> None:
    db = SessionLocal()
    try:
        app = db.get(Application, app_id)
        if app and app.state not in ("submitted", "skipped"):
            app.state, app.note = state, note
            db.commit()
    finally:
        db.close()


def _launch(pw, user_id: int):
    """Returns (context, closed event). The profile keeps career-site logins."""
    profile = settings.upload_path / str(user_id) / "browser"
    profile.mkdir(parents=True, exist_ok=True)
    ctx = pw.chromium.launch_persistent_context(
        str(profile), headless=False, viewport={"width": 1280, "height": 860})
    closed = threading.Event()
    ctx.on("close", lambda *_: closed.set())
    return ctx, closed


def _fill(ctx, job) -> None:
    app_id, url, resume, cv_label, contact = job
    page = ctx.new_page()
    page.goto(url, timeout=45000, wait_until="domcontentloaded")
    page.wait_for_timeout(2500)
    n = applier._prefill(page, resume, contact)
    attached = page.evaluate(
        "() => [...document.querySelectorAll('input[type=file]')].some(f => f.files.length)")
    if n:
        note = f"Filled {n} field(s)" + (f", with {cv_label} attached" if attached else "") \
            + ". Check the form, then submit it yourself."
    else:
        note = "Opened the posting, but found no form to fill. Click Apply there and complete it."
    _record(app_id, "opened", note)


def _worker(user_id: int, q: queue.Queue) -> None:
    current = None
    try:
        from playwright.sync_api import sync_playwright

        with sync_playwright() as pw:
            ctx, closed = _launch(pw, user_id)
            while True:
                try:
                    current = q.get_nowait()
                except queue.Empty:
                    # Idle: stop once the user has closed the window, otherwise
                    # wait a little so Playwright can process browser events.
                    with _lock:
                        if (closed.is_set() or not ctx.pages) and q.empty():
                            _queues.pop(user_id, None)
                            break
                    try:
                        ctx.pages[0].wait_for_timeout(400)
                    except Exception:  # noqa: BLE001 - tab closed while waiting
                        pass
                    continue
                try:
                    if closed.is_set():
                        ctx, closed = _launch(pw, user_id)
                    _fill(ctx, current)
                except Exception as exc:  # noqa: BLE001
                    _record(current[0], "ready",
                            f"Could not open the page automatically ({exc.__class__.__name__}). "
                            "Use the posting link instead.")
                current = None
            if not closed.is_set():
                ctx.close()
    except Exception as exc:  # noqa: BLE001 - e.g. browser not installed
        with _lock:
            if _queues.get(user_id) is q:
                _queues.pop(user_id)
        pending = [current] if current else []
        while not q.empty():
            pending.append(q.get_nowait())
        for job in pending:
            _record(job[0], "ready", f"The browser could not start ({exc.__class__.__name__}).")

"""A user's own logins to job sites (LOCAL_MODE). Hosted, see extension.py.

Connect opens the site's real login page in a visible browser; the user signs in
there. We keep that browser folder (the session), one per user and site, and
never see the password. Disconnect deletes the folder.
"""
from __future__ import annotations

import shutil
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from sqlalchemy import select

from ..config import settings
from ..database import SessionLocal
from ..models import PortalConnection
from . import pipeline  # noqa: F401  (puts the repo root on sys.path)

from src.scrapers import portals  # noqa: E402

PORTALS = portals.ALL_PORTALS
LOGIN_MINUTES = 10
SEARCHES = 4  # roles searched per site; each one is a page load per city

_lock = threading.Lock()
_busy: dict[tuple[int, str], threading.Event] = {}  # open login windows -> "I'm done"


class Busy(Exception):
    """The browser folder for this site is in use."""


def root(user_id: int) -> Path:
    return settings.upload_path / str(user_id) / "portals"


def _save(user_id: int, portal: str, state: str, note: str, count: int | None = None) -> None:
    db = SessionLocal()
    try:
        c = db.get(PortalConnection, (user_id, portal))
        if c is None:  # disconnected meanwhile
            return
        c.state, c.note, c.checked_at = state, note[:300], datetime.now(timezone.utc)
        if count is not None:
            c.last_count = count
        db.commit()
    finally:
        db.close()


def _claim(user_id: int, portal: str) -> threading.Event:
    with _lock:
        if (user_id, portal) in _busy:
            raise Busy
        done = _busy[(user_id, portal)] = threading.Event()
        return done


def _release(user_id: int, portal: str) -> None:
    with _lock:
        _busy.pop((user_id, portal), None)


def connect(user_id: int, portal: str) -> None:
    done = _claim(user_id, portal)
    threading.Thread(target=_login_window, args=(user_id, portal, done), daemon=True).start()


def finish(user_id: int, portal: str) -> bool:
    """The user says they've logged in. False if no login window is open."""
    with _lock:
        done = _busy.get((user_id, portal))
    if done:
        done.set()
    return done is not None


def _login_window(user_id: int, portal: str, done: threading.Event) -> None:
    state, note = "login", "The login window was closed before you finished. Connect again."
    try:
        from playwright.sync_api import sync_playwright

        with sync_playwright() as pw:
            ctx = portals.open_context(pw, root(user_id) / portal)
            try:
                page = ctx.pages[0] if ctx.pages else ctx.new_page()
                page.goto(portals.LOGIN_URLS[portal], wait_until="domcontentloaded", timeout=45000)
                deadline = time.monotonic() + LOGIN_MINUTES * 60
                while not done.is_set():
                    if time.monotonic() > deadline:
                        note = "The login window timed out. Connect again."
                        break
                    if not ctx.pages:
                        break  # the user closed the window
                    try:
                        # Waiting through Playwright keeps the window responsive.
                        ctx.pages[0].wait_for_timeout(500)
                    except Exception:  # noqa: BLE001 - a tab or sign-in pop-up closed
                        pass
                else:
                    page = ctx.new_page()
                    result = portals.check_login(page, portal)
                    state, note = {
                        "ok": ("connected", "Ready for your daily run."),
                        "login": ("login", "You weren't logged in yet. Connect again."),
                        "blocked": ("blocked", "The site asked to prove you're human. Try again later."),
                    }[result]
            finally:
                try:
                    ctx.close()
                except Exception:  # noqa: BLE001 - already closed
                    pass
    except Exception as exc:  # noqa: BLE001
        print(f"[connections] {portal}: {exc.__class__.__name__}: {exc}")
        if not done.is_set():
            note = "The login page couldn't be opened. Check your connection and try again."
        else:
            note = "The login couldn't be checked. Connect again."
    finally:
        _release(user_id, portal)
        _save(user_id, portal, state, note)


def disconnect(user_id: int, portal: str) -> None:
    _claim(user_id, portal)  # refuse while a window or the daily run is using it
    try:
        folder = root(user_id) / portal
        if folder.exists():
            shutil.rmtree(folder)
    finally:
        _release(user_id, portal)


def reader(user_id: int):
    """The daily run's extra source: the user's connected sites, or None."""
    if not settings.local_mode:
        return None
    db = SessionLocal()
    try:
        names = list(db.scalars(select(PortalConnection.portal).where(
            PortalConnection.user_id == user_id, PortalConnection.enabled.is_(True),
            # A bot check or a one-off error may be gone today; a lost login isn't.
            PortalConnection.state.in_(("connected", "blocked", "error")))))
    finally:
        db.close()
    if not names:
        return None

    def read(keywords: list[str], cities: list[str]) -> list[dict]:
        jobs: list[dict] = []
        for portal in names:
            try:
                _claim(user_id, portal)
            except Busy:
                continue
            try:
                jobs += portals.scrape(
                    keywords, cities, [portal], profile_root=root(user_id),
                    search_for=keywords[:SEARCHES],
                    on_result=lambda name, state, note, kept: _save(
                        user_id, name, "connected" if state == "ok" else state, note, kept))
            finally:
                _release(user_id, portal)
        return jobs

    return read

"""Job sites read by the browser extension, in each user's own logged-in browser.

A hosted server has no screen to log in on, so the extension opens the pages and
sends back the job cards it saw. The page list and selectors come from here, so a
site changing its layout doesn't need a new extension.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from urllib.parse import urlsplit

from sqlalchemy import select

from ..config import settings
from ..database import SessionLocal
from ..models import MatchRun, PortalConnection, Profile, User
from . import applications, connections, pipeline, scheduler, usage
from .runner import save_results

from src.scrapers import portals  # noqa: E402  (path set up by the services)

DOMAINS = {p: ("talent500.com" if p == "talent500" else urlsplit(url).hostname.split(".", 1)[1])
           for p, url in portals.LOGIN_URLS.items()}

NOTES = {
    "connected": "Ready for your daily run.",
    "login": "You're not logged in to this site. Connect again.",
    "blocked": "The site asked to prove you're human. Open it, complete the check, then connect again.",
    "closed": "The window was closed before this site was finished.",
    "cancelled": "The login tab was closed before you finished. Connect again.",
    "failed": "The site couldn't be opened.",
    "empty": "No jobs could be read. The site's layout may have changed.",
}
# What the extension reports -> the state we keep.
STATES = {"connected": "connected", "login": "login", "cancelled": "login", "blocked": "blocked",
          "closed": "error", "failed": "error", "empty": "error"}


def _profile(db, user_id: int) -> dict | None:
    row = db.scalar(select(Profile).where(Profile.user_id == user_id))
    return json.loads(row.data or "{}") if row else None


def plan(db, user: User) -> dict:
    """What the extension should open, and when."""
    c = scheduler.get_config(db, user.id)
    profile = _profile(db, user.id)
    active = c.enabled and usage.can_schedule(user.plan) and profile is not None
    at = scheduler.next_run_at(c) if active else None
    keywords = scheduler.keywords_for(c, profile or {})[:connections.SEARCHES]
    cities = [x.strip() for x in c.cities.split(",") if x.strip()]
    rows = {r.portal: r for r in db.scalars(
        select(PortalConnection).where(PortalConnection.user_id == user.id))}

    def site(portal: str) -> dict:
        row = rows.get(portal)
        # A bot check or a one-off error may be gone today; a lost login isn't.
        read = bool(profile and row and row.enabled and row.state in ("connected", "blocked", "error"))
        return {
            "portal": portal, "domain": DOMAINS[portal], "login_url": portals.LOGIN_URLS[portal],
            "check_url": portals.search_urls(portal, ["AI Engineer"], ["Bangalore"])[0],
            "urls": portals.search_urls(portal, keywords, cities) if read else [],
            "cards": portals.SITES[portal],
        }

    return {
        "next_at": at.astimezone(timezone.utc).isoformat() if at else None,
        "logged_out": portals._LOGGED_OUT.pattern,
        "challenges": list(portals._CHALLENGE_TITLES),
        "sites": [site(p) for p in connections.PORTALS],
    }


def set_state(db, user_id: int, portal: str, report: str, note: str = "", count: int | None = None) -> bool:
    """False if the user disconnected this site meanwhile."""
    c = db.get(PortalConnection, (user_id, portal))
    if c is None:
        return False
    c.state, c.note, c.checked_at = STATES[report], (note or NOTES[report])[:300], datetime.now(timezone.utc)
    if count is not None:
        c.last_count = count
    db.commit()
    return True


def _own_link(portal: str, url: str) -> bool:
    """Links are shown for the user to click, so only the site's own pages pass."""
    p = urlsplit(url)
    host = p.hostname or ""
    return p.scheme == "https" and (host == DOMAINS[portal] or host.endswith("." + DOMAINS[portal]))


def save_jobs(user_id: int, portal: str, report: str, raw: list[dict]) -> None:
    """Score one site's job cards like any other source and add the ones that fit."""
    db = SessionLocal()
    try:
        profile = _profile(db, user_id)
        if profile is None:
            return
        c = scheduler.get_config(db, user_id)
        keywords = scheduler.keywords_for(c, profile)
        cities = [x.strip() for x in c.cities.split(",") if x.strip()]

        seen: dict[str, dict] = {}
        for card in raw:
            job = portals._normalize(portal, card)
            if job and _own_link(portal, job["url"]):
                seen.setdefault(job["url"], job)
        fit = pipeline.wanted([j for j in seen.values() if portals.fits(j, keywords)], cities, c.company_type)
        results = pipeline.rank(profile, fit, c.cities, len(fit), None, c.company_type, c.job_type)

        new = 0
        if results:
            run = MatchRun(user_id=user_id, keywords=", ".join(keywords)[:500], location=c.cities, kind="sites")
            db.add(run)
            db.flush()
            save_results(db, run, results)
            new = run.new_jobs
            db.commit()

        if report == "connected" and not seen:
            report = "empty"
        note = f"Read {len(seen)} job{'s' * (len(seen) != 1)}: {len(results)} fit your roles and cities, {new} new." if seen else ""
        if note and report != "connected":
            note = f"{NOTES[report]} {note}"
        set_state(db, user_id, portal, report, note, len(results))
    finally:
        db.close()

    if new:
        try:
            applications.auto_prepare(user_id)
        except Exception as exc:  # noqa: BLE001 - the jobs are saved either way
            print(f"[auto-prepare] error: {exc}")


def available() -> bool:
    return not settings.local_mode

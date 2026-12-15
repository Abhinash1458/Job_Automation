"""Daily runs at each user's chosen local time.

An in-app asyncio loop (started on FastAPI startup) checks every
`scheduler_interval_minutes`. If the app wasn't running at the chosen time, the
run starts as soon as it is, once per local day.
"""
from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from sqlalchemy import select

from ..config import settings
from ..database import SessionLocal, get_or_create
from ..models import DailyConfig, MatchRun, Profile, User
from . import pipeline, usage
from .queue import enqueue_match_run


def get_config(db, user_id: int) -> DailyConfig:
    return get_or_create(db, DailyConfig, user_id)


def local_now(c: DailyConfig) -> datetime:
    return datetime.now(timezone.utc).astimezone(ZoneInfo(c.timezone))


def is_due(c: DailyConfig, now: datetime) -> bool:
    """HH:MM strings compare correctly as text."""
    return c.enabled and c.last_date != now.date().isoformat() and now.strftime("%H:%M") >= c.run_at


def next_run(c: DailyConfig) -> str:
    """Local "YYYY-MM-DD HH:MM" of the next run, or "" when switched off."""
    if not c.enabled:
        return ""
    now = local_now(c)
    day = now.date()
    if c.last_date == day.isoformat():
        day += timedelta(days=1)
    return f"{day.isoformat()} {c.run_at}"


def next_run_at(c: DailyConfig) -> datetime | None:
    """The same as a moment in time. In the past if today's run is still due."""
    text = next_run(c)
    return datetime.strptime(text, "%Y-%m-%d %H:%M").replace(tzinfo=ZoneInfo(c.timezone)) if text else None


def keywords_for(c: DailyConfig, profile: dict) -> list[str]:
    return [r.strip() for r in c.roles.split(",") if r.strip()] or pipeline.default_keywords(profile)


def active_run(db, user_id: int) -> MatchRun | None:
    return db.scalar(select(MatchRun).where(
        MatchRun.user_id == user_id, MatchRun.kind == "daily",
        MatchRun.status.in_(("pending", "running"))))


def start_run_for_user(db, user: User) -> MatchRun | None:
    """Build + enqueue a daily run. Returns the run, or None if there's no CV."""
    profile_row = db.scalar(select(Profile).where(Profile.user_id == user.id))
    if profile_row is None:
        return None
    profile = json.loads(profile_row.data or "{}")

    from src import config as src_config

    c = get_config(db, user.id)
    keywords = keywords_for(c, profile)
    run = MatchRun(user_id=user.id, keywords=", ".join(keywords)[:500], location=c.cities,
                   status="pending", kind="daily")
    db.add(run)
    db.commit()
    db.refresh(run)
    enqueue_match_run(run.id, profile, keywords, c.cities, src_config.MAX_JOBS_PER_RUN * 2,
                      c.company_type, c.job_type)
    return run


def run_due_scheduled() -> int:
    """Start runs for everyone whose time has come today. Returns the count."""
    db = SessionLocal()
    triggered = 0
    try:
        for c in db.scalars(select(DailyConfig).where(DailyConfig.enabled.is_(True))).all():
            user = db.get(User, c.user_id)
            now = local_now(c)
            if not is_due(c, now) or not usage.can_schedule(user.plan) or active_run(db, user.id):
                continue
            if start_run_for_user(db, user) is not None:
                c.last_date = now.date().isoformat()
                db.commit()
                triggered += 1
    finally:
        db.close()
    return triggered


async def scheduler_loop() -> None:
    interval = max(1, settings.scheduler_interval_minutes) * 60
    while True:
        try:
            n = run_due_scheduled()
            if n:
                print(f"[scheduler] triggered {n} scheduled run(s)")
        except Exception as exc:  # noqa: BLE001 - never let the loop die
            print(f"[scheduler] error: {exc}")
        await asyncio.sleep(interval)

"""One setup for the daily run: when, what to search, and which job sites to read."""
from __future__ import annotations

import json
from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import settings
from ..database import get_db
from ..models import MatchRun, PortalConnection, Profile, User
from ..services import connections, pipeline, scheduler, usage

router = APIRouter(tags=["daily"])

Portal = Literal["naukri", "linkedin", "indeed", "foundit", "instahyre", "talent500"]


class DailyIn(BaseModel):
    enabled: bool
    run_at: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    timezone: str = Field(max_length=60)
    roles: str = Field("", max_length=500)
    cities: list[Literal["Bangalore", "Hyderabad"]] = Field(min_length=1)
    company_type: Literal["any", "gcc", "product", "startup", "service"]
    job_type: Literal["any", "full_time", "contract", "remote"]

    @field_validator("timezone")
    @classmethod
    def known_zone(cls, v: str) -> str:
        try:
            ZoneInfo(v)
        except Exception as exc:  # noqa: BLE001 - several error types for bad names
            raise ValueError("unknown time zone") from exc
        return v


class RunOut(BaseModel):
    id: int
    status: str
    error: str
    total: int
    new_jobs: int
    started_at: datetime


class DailyOut(DailyIn):
    allowed: bool
    hosted: bool
    has_cv: bool
    roles_from_cv: list[str]
    next_run: str
    last_run: RunOut | None


class ConnectionOut(BaseModel):
    portal: str
    state: str               # none | connecting | connected | login | blocked | error
    enabled: bool
    note: str
    last_count: int | None
    checked_at: datetime | None


class ConnectionList(BaseModel):
    via: Literal["window", "extension"]  # a browser window on this PC, or the user's own browser
    items: list[ConnectionOut]


class Include(BaseModel):
    enabled: bool


def _daily(db: Session, user: User) -> DailyOut:
    c = scheduler.get_config(db, user.id)
    p = db.scalar(select(Profile).where(Profile.user_id == user.id))
    run = db.scalar(select(MatchRun).where(MatchRun.user_id == user.id, MatchRun.kind == "daily")
                    .order_by(MatchRun.id.desc()))
    return DailyOut(
        enabled=c.enabled, run_at=c.run_at, timezone=c.timezone, roles=c.roles,
        cities=[x.strip() for x in c.cities.split(",")], company_type=c.company_type,
        job_type=c.job_type, allowed=usage.can_schedule(user.plan),
        hosted=not settings.local_mode, has_cv=p is not None,
        roles_from_cv=pipeline.default_keywords(json.loads(p.data or "{}")) if p else [],
        next_run=scheduler.next_run(c),
        last_run=RunOut(id=run.id, status=run.status, error=run.error, total=run.total,
                        new_jobs=run.new_jobs, started_at=run.created_at) if run else None,
    )


def _list(db: Session, user_id: int) -> ConnectionList:
    rows = {c.portal: c for c in db.scalars(
        select(PortalConnection).where(PortalConnection.user_id == user_id))}
    return ConnectionList(via="window" if settings.local_mode else "extension", items=[
        ConnectionOut(portal=p, state=c.state, enabled=c.enabled, note=c.note,
                      last_count=c.last_count, checked_at=c.checked_at)
        if (c := rows.get(p)) else
        ConnectionOut(portal=p, state="none", enabled=False, note="", last_count=None, checked_at=None)
        for p in connections.PORTALS])


@router.get("/daily", response_model=DailyOut)
def read_daily(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _daily(db, user)


@router.put("/daily", response_model=DailyOut)
def save_daily(req: DailyIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if req.enabled:
        usage.require_scheduling(user.plan)
    c = scheduler.get_config(db, user.id)
    rescheduled = req.enabled and (not c.enabled or (req.run_at, req.timezone) != (c.run_at, c.timezone))
    c.enabled, c.run_at, c.timezone = req.enabled, req.run_at, req.timezone
    c.roles = ", ".join(r.strip() for r in req.roles.split(",") if r.strip())
    c.cities, c.company_type, c.job_type = ", ".join(req.cities), req.company_type, req.job_type
    if rescheduled:
        # Setting 08:00 in the afternoon means tomorrow, not right now. A time still
        # ahead today runs today, even if an earlier one was skipped.
        now = scheduler.local_now(c)
        c.last_date = now.date().isoformat() if now.strftime("%H:%M") >= c.run_at else ""
    db.commit()
    return _daily(db, user)


@router.post("/daily/run", response_model=DailyOut, status_code=202)
def run_now(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    usage.require_scheduling(user.plan)
    if scheduler.active_run(db, user.id):
        raise HTTPException(status_code=409, detail="A run is already in progress.")
    usage.enforce_run_limit(db, user)
    if scheduler.start_run_for_user(db, user) is None:
        raise HTTPException(status_code=400, detail="Upload your CV first.")
    return _daily(db, user)


@router.get("/connections", response_model=ConnectionList)
def list_connections(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return _list(db, user.id)


@router.post("/connections/{portal}", response_model=ConnectionList, status_code=202)
def connect(portal: Portal, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Open the site's login page in a browser window on this PC. When hosted, the
    extension opens it in the user's browser and reports back (routers/extension.py)."""
    c = db.get(PortalConnection, (user.id, portal))
    if c is None:
        c = PortalConnection(user_id=user.id, portal=portal)
        db.add(c)
    before = (c.state, c.note)
    c.state, c.note = "connecting", ""
    db.commit()  # first, so the window's own result can't be overwritten
    if not settings.local_mode:
        return _list(db, user.id)
    try:
        connections.connect(user.id, portal)
    except connections.Busy:
        if before[0] != "connecting":
            c.state, c.note = before
            db.commit()
        raise HTTPException(status_code=409, detail="This site is in use right now. Try again in a few minutes.")
    return _list(db, user.id)


@router.post("/connections/{portal}/finish", status_code=202)
def finish(portal: Portal, user: User = Depends(get_current_user)):
    if not connections.finish(user.id, portal):
        raise HTTPException(status_code=409, detail="The login window isn't open. Connect again.")
    return {"ok": True}


@router.patch("/connections/{portal}", response_model=ConnectionList)
def include(portal: Portal, req: Include, user: User = Depends(get_current_user),
            db: Session = Depends(get_db)):
    c = db.get(PortalConnection, (user.id, portal))
    if c is None:
        raise HTTPException(status_code=404, detail="Connect this site first.")
    c.enabled = req.enabled
    db.commit()
    return _list(db, user.id)


@router.delete("/connections/{portal}", response_model=ConnectionList)
def disconnect(portal: Portal, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Forget the login: deletes the saved browser session from this PC. When
    hosted there is none; the user's browser just isn't used for this site any more."""
    try:
        if settings.local_mode:
            connections.disconnect(user.id, portal)
    except connections.Busy:
        raise HTTPException(status_code=409, detail="This site is in use right now. Try again in a few minutes.")
    except OSError:
        raise HTTPException(status_code=409, detail="The saved login couldn't be deleted. Close its browser window and try again.")
    c = db.get(PortalConnection, (user.id, portal))
    if c is not None:
        db.delete(c)
        db.commit()
    return _list(db, user.id)

"""Browse jobs, add your own link, and run applications through to submission."""
from __future__ import annotations

import json
import re
from datetime import datetime
from typing import Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, Field, HttpUrl
from sqlalchemy import select
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..config import settings
from ..database import get_db
from ..models import Application, Match, MatchRun, User
from ..services import applications as svc
from ..services import apply_browser, match_engine

from src import report as src_report  # noqa: E402  (path set up by the services)

router = APIRouter(tags=["applications"])


class JobOut(BaseModel):
    id: int
    url: str
    title: str
    company: str
    location: str
    source: str
    score: int
    verdict: str
    reasons: list[str]
    missing: list[str]
    status: str
    days_old: int | None
    workplace: str            # remote | hybrid | onsite | "" when the posting doesn't say
    years_required: float | None
    company_kind: str         # gcc | product | service | unknown
    application_state: str | None


class ApplicationOut(BaseModel):
    id: int
    match_id: int
    state: str
    note: str
    auto: bool
    title: str
    company: str
    location: str
    url: str
    score: int
    has_packet: bool
    cv: str                   # "" | draft | approved
    updated_at: datetime


class ApplicationList(BaseModel):
    can_open_browser: bool
    items: list[ApplicationOut]


class ApplyRequest(BaseModel):
    match_ids: list[int] = Field(min_length=1, max_length=20)


class StateUpdate(BaseModel):
    state: Literal["submitted", "skipped"]


class LinkIn(BaseModel):
    url: HttpUrl  # http/https only: this is rendered as a link and opened in a browser
    title: str = Field(min_length=2, max_length=300)
    company: str = Field(min_length=1, max_length=200)
    location: str = Field("", max_length=200)
    description: str = Field("", max_length=20000)


class SettingsIO(BaseModel):
    write_packet: bool
    adapt_cv: bool
    auto_prepare: bool
    min_score: int = Field(ge=50, le=100)
    max_per_day: int = Field(ge=1, le=20)
    phone: str = Field("", max_length=40)
    linkedin_url: str = Field("", max_length=300)
    portfolio_url: str = Field("", max_length=300)


def _workplace(m: Match) -> str:
    text = f"{m.title} {m.location} {m.description}".lower()
    if "hybrid" in text:
        return "hybrid"
    if "remote" in f"{m.title} {m.location}".lower() or re.search(
            r"\b(fully|100%) remote\b|\bremote (role|position|job)\b", text):
        return "remote"
    if re.search(r"\b(on-?site|in-office|work from office)\b", text):
        return "onsite"
    return ""


def _job(m: Match, app_state: str | None) -> JobOut:
    return JobOut(
        id=m.id, url=m.url, title=m.title, company=m.company, location=m.location,
        source=m.source, score=m.score, verdict=m.verdict,
        reasons=json.loads(m.reasons or "[]"), missing=json.loads(m.missing or "[]"),
        status=m.status, days_old=src_report.days_old(m.posted or ""),
        workplace=_workplace(m),
        years_required=match_engine._required_years(m.title, m.description),
        company_kind=match_engine.classify_company(m.company), application_state=app_state,
    )


def _app(a: Application) -> ApplicationOut:
    m = a.match
    return ApplicationOut(
        id=a.id, match_id=m.id, state=a.state, note=a.note, auto=a.auto, title=m.title,
        company=m.company, location=m.location, url=m.url, score=m.score,
        has_packet=bool(m.cover_letter), cv=svc.cv_state(m), updated_at=a.updated_at,
    )


def _owned(app_id: int, user: User, db: Session) -> Application:
    a = db.get(Application, app_id)
    if a is None or a.user_id != user.id:
        raise HTTPException(status_code=404, detail="Application not found")
    return a


@router.get("/jobs", response_model=list[JobOut])
def browse_jobs(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    states = {mid: state for mid, state in db.execute(
        select(Application.match_id, Application.state).where(Application.user_id == user.id))}
    return [_job(m, states.get(m.id)) for m in svc.unique_matches(db, user.id)]


@router.post("/jobs/link", response_model=JobOut, status_code=201)
def add_link(req: LinkIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    """Score a job the user found elsewhere. We never fetch the URL ourselves."""
    url = str(req.url)
    if len(url) > 1024:
        raise HTTPException(status_code=400, detail="That link is too long.")
    profile = svc.load_profile(db, user.id)
    if not profile:
        raise HTTPException(status_code=400, detail="Upload a CV first so the job can be scored.")
    if db.scalar(select(Match.id).where(Match.user_id == user.id, Match.url == url)):
        raise HTTPException(status_code=409, detail="That job is already in your list.")

    holder = db.scalar(select(MatchRun).where(
        MatchRun.user_id == user.id, MatchRun.status == "manual"))
    if holder is None:
        holder = MatchRun(user_id=user.id, status="manual", keywords="Added by you")
        db.add(holder)
        db.flush()
    job = {"title": req.title, "company": req.company, "location": req.location,
           "description": req.description}
    r = match_engine.score(profile, job)
    m = Match(
        run_id=holder.id, user_id=user.id, url=url, source="added by you", posted="",
        title=req.title, company=req.company, location=req.location,
        description=req.description, score=r["score"], verdict=r["verdict"],
        reasons=json.dumps(r["reasons"]), missing=json.dumps(r["missing"]),
        breakdown=json.dumps(r["breakdown"]),
    )
    db.add(m)
    db.commit()
    return _job(m, None)


@router.get("/applications", response_model=ApplicationList)
def list_applications(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(select(Application).where(Application.user_id == user.id)
                      .order_by(Application.updated_at.desc())).all()
    return ApplicationList(can_open_browser=settings.local_mode, items=[_app(a) for a in rows])


@router.post("/applications", response_model=list[ApplicationOut], status_code=202)
def create_applications(req: ApplyRequest, tasks: BackgroundTasks,
                        user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    ids = list(dict.fromkeys(req.match_ids))
    found = {m.id: m for m in db.scalars(
        select(Match).where(Match.id.in_(ids), Match.user_id == user.id))}
    if len(found) != len(ids):
        raise HTTPException(status_code=404, detail="Job not found")
    apps = svc.queue(db, user.id, [found[i] for i in ids])
    tasks.add_task(svc.prepare, [a.id for a in apps])
    return [_app(a) for a in apps]


@router.post("/applications/{app_id}/open", status_code=202)
def open_form(app_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if not settings.local_mode:
        raise HTTPException(status_code=409,
                            detail="Form filling only works when the app runs on your own PC.")
    a = _owned(app_id, user, db)
    if a.state not in ("ready", "opened"):
        raise HTTPException(status_code=409, detail="This application isn't ready to open.")
    if not re.match(r"https?://", a.match.url, re.I):
        raise HTTPException(status_code=400, detail="This job has no usable link.")
    resume, label = svc.cv_file_for(db, user, a.match)
    apply_browser.open_application(
        a.id, user.id, a.match.url, resume, label, svc.contact_for(db, user))
    return {"ok": True}


@router.patch("/applications/{app_id}", response_model=ApplicationOut)
def update_application(app_id: int, req: StateUpdate, user: User = Depends(get_current_user),
                       db: Session = Depends(get_db)):
    a = _owned(app_id, user, db)
    svc.set_state(db, a, req.state)
    return _app(a)


@router.get("/apply-settings", response_model=SettingsIO)
def read_settings(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = svc.get_settings(db, user.id)
    return SettingsIO(**{f: getattr(s, f) for f in SettingsIO.model_fields})


@router.put("/apply-settings", response_model=SettingsIO)
def save_settings(req: SettingsIO, user: User = Depends(get_current_user),
                  db: Session = Depends(get_db)):
    s = svc.get_settings(db, user.id)
    for field, value in req.model_dump().items():
        setattr(s, field, value)
    db.commit()
    return req

"""Application lifecycle: prepare a packet, open the form, track the outcome.

The app prepares and pre-fills; the user always reviews and presses Submit.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import SessionLocal, get_or_create
from ..models import (
    Application, ApplySettings, Match, MatchRun, PortalConnection, Profile, User,
)
from . import cv_tailor, pipeline, usage

IN_PROGRESS = ("queued", "preparing")


def _now() -> datetime:
    return datetime.now(timezone.utc)


def get_settings(db: Session, user_id: int) -> ApplySettings:
    return get_or_create(db, ApplySettings, user_id)


def load_profile(db: Session, user_id: int) -> dict:
    row = db.scalar(select(Profile).where(Profile.user_id == user_id))
    return json.loads(row.data or "{}") if row else {}


def contact_for(db: Session, user: User) -> dict:
    """Details used to fill forms and sign cover letters, all from this user."""
    s = get_settings(db, user.id)
    return {
        "full_name": load_profile(db, user.id).get("full_name") or user.full_name,
        "email": user.email, "phone": s.phone, "linkedin": s.linkedin_url,
        "portfolio": s.portfolio_url, "github": "",
    }


def write_packet(db: Session, user: User, m: Match) -> None:
    """Generate and store the tailored packet. Raises if the LLM call fails."""
    job = {"title": m.title, "company": m.company, "location": m.location,
           "description": m.description}
    packet = pipeline.tailor_packet(load_profile(db, user.id), job, contact_for(db, user))
    m.cover_letter = packet.get("cover_letter", "")
    m.pitch = packet.get("pitch", "")
    m.answers = json.dumps(packet.get("answers", []))
    m.packet_at = _now()
    db.commit()


def resume_path(p: Profile) -> str:
    """Path of the user's original CV, put back on disk if the host wiped it."""
    path = Path(p.resume_path)
    if p.resume_path and not path.is_file() and p.resume_file:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(p.resume_file)
    return p.resume_path


def write_cv(db: Session, user: User, m: Match) -> None:
    """Propose an adapted CV for this job. It stays a draft until the user approves."""
    p = db.scalar(select(Profile).where(Profile.user_id == user.id))
    if p is None:
        raise ValueError("Upload a CV first.")
    if not p.full_cv:
        p.full_cv = json.dumps(cv_tailor.read_full_cv(resume_path(p)))
        db.commit()
    job = {"title": m.title, "company": m.company, "description": m.description}
    m.cv = json.dumps(cv_tailor.tailor(json.loads(p.full_cv), job))
    m.packet_at = _now()
    db.commit()


def cv_state(m: Match) -> str:
    """"" (none) | draft | approved"""
    if not m.cv:
        return ""
    return "approved" if json.loads(m.cv)["approved"] else "draft"


def cv_file_for(db: Session, user: User, m: Match) -> tuple[str, str]:
    """(path, label) of the CV to attach. Drafts are never attached."""
    if cv_state(m) == "approved":
        cv = cv_tailor.build(json.loads(m.cv))
        folder = settings.upload_path / str(user.id) / "cv" / str(m.id)
        folder.mkdir(parents=True, exist_ok=True)
        path: Path = folder / cv_tailor.file_name(cv)
        path.write_bytes(cv_tailor.to_docx(cv))
        return str(path), "the CV adapted for this job"
    p = db.scalar(select(Profile).where(Profile.user_id == user.id))
    return (resume_path(p) if p else ""), "your original CV"


def queue(db: Session, user_id: int, matches: list[Match], auto: bool = False) -> list[Application]:
    """Create (or revive) an application per match. Finished ones are left alone."""
    out: list[Application] = []
    for m in matches:
        app = db.scalar(select(Application).where(
            Application.user_id == user_id, Application.match_id == m.id))
        if app is None:
            app = Application(user_id=user_id, match_id=m.id, state="queued", note="", auto=auto)
            db.add(app)
        elif app.state in ("failed", "skipped"):
            app.state, app.note = "queued", ""
        else:
            continue
        m.status = "approved"
        out.append(app)
    db.commit()
    return out


def prepare(application_ids: list[int]) -> None:
    """Background job: write packets one by one. Owns its DB session."""
    db = SessionLocal()
    try:
        for app_id in application_ids:
            app = db.get(Application, app_id)
            if app is None or app.state != "queued":
                continue
            app.state = "preparing"
            db.commit()
            user, m = db.get(User, app.user_id), app.match
            s = get_settings(db, user.id)
            want_letter = s.write_packet and not m.cover_letter
            want_cv = s.adapt_cv and not m.cv
            state, note = "ready", ""
            if want_letter or want_cv:
                try:
                    if not pipeline.has_llm_key():
                        raise RuntimeError("no LLM API key is configured")
                    if not usage.counted_today(m):
                        usage.enforce_tailor_limit(db, user)
                    if want_letter:
                        write_packet(db, user, m)
                except HTTPException as exc:  # plan limit: still usable without extras
                    note, want_cv = f"Nothing was written for this one: {exc.detail}", False
                except Exception as exc:  # noqa: BLE001
                    db.rollback()
                    state, want_cv = "failed", False
                    note = f"Could not write the cover letter: {str(exc)[:300]}"
            if want_cv:
                try:
                    write_cv(db, user, m)
                except Exception as exc:  # noqa: BLE001 - the original CV still works
                    db.rollback()
                    note = f"Your original CV will be used. Adapting it failed: {str(exc)[:200]}"
            # The user may have skipped it while the packet was being written.
            db.refresh(app)
            if app.state == "preparing":
                app.state, app.note = state, note
                db.commit()
    finally:
        db.close()


def auto_prepare(user_id: int) -> int:
    """After a search: prepare the best new matches, within the user's own limits."""
    db = SessionLocal()
    try:
        s = get_settings(db, user_id)
        if not s.auto_prepare:
            return 0
        start = _now().replace(hour=0, minute=0, second=0, microsecond=0)
        used = db.scalar(select(func.count(Application.id)).where(
            Application.user_id == user_id, Application.auto.is_(True),
            Application.created_at >= start)) or 0
        room = s.max_per_day - used
        if room <= 0:
            return 0
        picks = [m for m in unique_matches(db, user_id)
                 if m.status == "new" and m.score >= s.min_score][:room]
        ids = [a.id for a in queue(db, user_id, picks, auto=True)]
    finally:
        db.close()
    prepare(ids)
    return len(ids)


def unique_matches(db: Session, user_id: int) -> list[Match]:
    """One row per job URL, best score first. Repeat searches store the same job
    again, so prefer the row the user acted on, otherwise the newest."""
    best: dict[str, Match] = {}
    for m in db.scalars(select(Match).where(Match.user_id == user_id).order_by(Match.id.desc())):
        kept = best.get(m.url)
        if kept is None or (kept.status == "new" and m.status != "new"):
            best[m.url] = m
    return sorted(best.values(), key=lambda m: (-m.score, -m.id))


def set_state(db: Session, app: Application, state: str) -> None:
    app.state, app.note = state, ""
    if state == "submitted":
        app.submitted_at = _now()
        app.match.status = "applied"
    elif state == "skipped":
        app.match.status = "rejected"
    db.commit()


def sync_from_match(db: Session, m: Match) -> None:
    """Tracker moves are the user's word too: mirror them on the application."""
    app = db.scalar(select(Application).where(Application.match_id == m.id))
    if app is None:
        return
    if m.status == "applied" and app.state != "submitted":
        app.state, app.note, app.submitted_at = "submitted", "", _now()
    elif m.status == "rejected":
        app.state, app.note, app.submitted_at = "skipped", "", None
    elif m.status == "approved" and app.state in ("submitted", "skipped"):
        app.state, app.submitted_at = "ready", None


def recover_interrupted() -> None:
    """Preparation runs in-process, so anything mid-flight died with the server."""
    db = SessionLocal()
    try:
        for app in db.scalars(select(Application).where(Application.state.in_(IN_PROGRESS))):
            app.state, app.note = "failed", "The server restarted while preparing this. Try again."
        for run in db.scalars(select(MatchRun).where(MatchRun.status.in_(("pending", "running")))):
            run.status, run.error = "error", "The app was closed before this search finished."
        for c in db.scalars(select(PortalConnection).where(PortalConnection.state == "connecting")):
            c.state, c.note = "login", "The login wasn't finished. Connect again."
        db.commit()
    finally:
        db.close()

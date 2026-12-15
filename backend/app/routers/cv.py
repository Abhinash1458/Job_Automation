"""A CV adapted to one job: propose, review, approve, download."""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from ..auth import get_current_user
from ..database import get_db
from ..models import Match, User
from ..services import applications, cv_tailor, pipeline, usage

router = APIRouter(prefix="/matches", tags=["cv"])


class Change(BaseModel):
    id: str
    where: str
    before: str
    after: str
    on: bool


class Rejected(BaseModel):
    where: str
    text: str
    why: str


class CvOut(BaseModel):
    approved: bool
    changes: list[Change]
    rejected: list[Rejected]
    reorder_on: bool
    skills_first: list[str]
    gaps: list[str]
    lost: list[str]
    preview: dict


class ChangeEdit(BaseModel):
    id: str
    on: bool
    after: str = Field(min_length=1, max_length=2000)


class CvUpdate(BaseModel):
    changes: list[ChangeEdit]
    reorder_on: bool
    approved: bool


def _owned(match_id: int, user: User, db: Session) -> Match:
    m = db.get(Match, match_id)
    if m is None or m.user_id != user.id:
        raise HTTPException(status_code=404, detail="Match not found")
    return m


def _record(m: Match) -> dict:
    if not m.cv:
        raise HTTPException(status_code=404, detail="There is no adapted CV for this job yet.")
    return json.loads(m.cv)


def _out(r: dict) -> CvOut:
    return CvOut(approved=r["approved"], changes=r["changes"], rejected=r["rejected"],
                 reorder_on=r["reorder_on"], skills_first=r["skills_ranked"][:8], gaps=r["gaps"],
                 lost=r["lost"], preview=cv_tailor.build(r))


@router.get("/{match_id}/cv", response_model=CvOut | None)
def read_cv(match_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m = _owned(match_id, user, db)
    return _out(json.loads(m.cv)) if m.cv else None


@router.post("/{match_id}/cv", response_model=CvOut)
def create_cv(match_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m = _owned(match_id, user, db)
    if not pipeline.has_llm_key():
        raise HTTPException(status_code=503, detail="No LLM API key configured on the server.")
    # A job counts once a day, so its CV is included if its letter was written today.
    if m.cv or not usage.counted_today(m):
        usage.enforce_tailor_limit(db, user)
    try:
        applications.write_cv(db, user, m)
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        raise HTTPException(status_code=422, detail=f"Could not adapt your CV: {exc}")
    return _out(_record(m))


@router.put("/{match_id}/cv", response_model=CvOut)
def update_cv(match_id: int, req: CvUpdate, user: User = Depends(get_current_user),
              db: Session = Depends(get_db)):
    """Save the user's review. Their own wording is theirs to decide, so it isn't checked."""
    m = _owned(match_id, user, db)
    r = _record(m)
    edits = {c.id: c for c in req.changes}
    for c in r["changes"]:
        if c["id"] in edits:
            c["on"], c["after"] = edits[c["id"]].on, edits[c["id"]].after.strip() or c["after"]
    r["reorder_on"], r["approved"] = req.reorder_on, req.approved
    m.cv = json.dumps(r)
    db.commit()
    return _out(r)


@router.get("/{match_id}/cv.docx")
def download_cv(match_id: int, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    cv = cv_tailor.build(_record(_owned(match_id, user, db)))
    return Response(
        cv_tailor.to_docx(cv),
        media_type="application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        headers={"Content-Disposition": f'attachment; filename="{cv_tailor.file_name(cv)}"'},
    )

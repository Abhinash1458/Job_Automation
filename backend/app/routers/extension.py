"""What the browser extension talks to. Its key opens these endpoints and nothing else."""
from __future__ import annotations

from typing import Annotated, Literal

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException
from pydantic import BaseModel, BeforeValidator, Field
from sqlalchemy.orm import Session

from ..auth import create_extension_token, get_current_user, get_extension_user
from ..database import get_db
from ..models import User
from ..services import extension
from .daily import Portal

router = APIRouter(prefix="/extension", tags=["extension"])

Report = Literal["connected", "login", "cancelled", "blocked", "closed", "failed", "empty"]


def _cut(size: int):
    """Page text can be any length; keep the start rather than refuse the job."""
    return Annotated[str, BeforeValidator(lambda v: str(v or "")[:size])]


class Card(BaseModel):
    title: _cut(500) = ""
    company: _cut(300) = ""
    location: _cut(300) = ""
    posted: _cut(60) = ""
    href: _cut(2000) = ""
    jobid: _cut(40) = ""
    text: _cut(1000) = ""


class State(BaseModel):
    portal: Portal
    report: Report


class Jobs(State):
    jobs: list[Card] = Field(max_length=600)


@router.post("/token")
def token(user: User = Depends(get_current_user)) -> dict:
    if not extension.available():
        raise HTTPException(status_code=409, detail="This app opens job sites itself; no extension is needed.")
    return {"token": create_extension_token(user.id)}


@router.get("/plan")
def plan(user: User = Depends(get_extension_user), db: Session = Depends(get_db)) -> dict:
    return extension.plan(db, user)


@router.post("/state", status_code=204)
def state(req: State, user: User = Depends(get_extension_user), db: Session = Depends(get_db)) -> None:
    extension.set_state(db, user.id, req.portal, req.report)


@router.post("/jobs", status_code=202)
def jobs(req: Jobs, tasks: BackgroundTasks, user: User = Depends(get_extension_user)) -> dict:
    tasks.add_task(extension.save_jobs, user.id, req.portal, req.report, [c.model_dump() for c in req.jobs])
    return {"received": len(req.jobs)}

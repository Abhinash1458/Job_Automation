"""Usage accounting + plan-limit enforcement (per UTC day)."""
from __future__ import annotations

from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..models import Match, MatchRun, User
from ..plans import Plan, get_plan


def _day_bounds() -> tuple[datetime, datetime]:
    now = datetime.now(timezone.utc)
    start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    return start, now


def runs_today(db: Session, user_id: int) -> int:
    start, _ = _day_bounds()
    return db.scalar(
        select(func.count(MatchRun.id)).where(
            MatchRun.user_id == user_id, MatchRun.created_at >= start,
            MatchRun.status != "manual",  # holder for hand-added links, not a search
            MatchRun.kind != "sites",  # jobs sent by the extension, part of a daily run
        )
    ) or 0


def tailors_today(db: Session, user_id: int) -> int:
    """Jobs whose packet was (last) written today, whichever run they came from."""
    start, _ = _day_bounds()
    return db.scalar(
        select(func.count(Match.id)).where(Match.user_id == user_id, Match.packet_at >= start)
    ) or 0


def counted_today(m: Match) -> bool:
    """True if this job already used one of today's packets."""
    if m.packet_at is None:
        return False
    at = m.packet_at if m.packet_at.tzinfo else m.packet_at.replace(tzinfo=timezone.utc)
    return at >= _day_bounds()[0]


def usage_summary(db: Session, user: User) -> dict:
    plan = get_plan(user.plan)
    return {
        "plan": plan.code,
        "plan_name": plan.name,
        "runs_used": runs_today(db, user.id),
        "runs_limit": plan.runs_per_day,
        "tailors_used": tailors_today(db, user.id),
        "tailors_limit": plan.tailors_per_day,
        "scheduling": plan.scheduling,
    }


def _over(used: int, limit: int) -> bool:
    return limit != -1 and used >= limit


def enforce_run_limit(db: Session, user: User) -> None:
    plan = get_plan(user.plan)
    if _over(runs_today(db, user.id), plan.runs_per_day):
        raise HTTPException(
            status_code=402,
            detail=f"Daily limit reached: {plan.runs_per_day} searches or daily runs on {plan.name}. "
                   f"Upgrade to Pro for more.",
        )


def enforce_tailor_limit(db: Session, user: User) -> None:
    plan = get_plan(user.plan)
    if _over(tailors_today(db, user.id), plan.tailors_per_day):
        raise HTTPException(
            status_code=402,
            detail=f"Daily limit reached: {plan.tailors_per_day} applications prepared on {plan.name}. "
                   f"Upgrade to Pro for more.",
        )


def can_schedule(plan_code: str | None) -> bool:
    """A Pro feature when hosted; free on the user's own PC."""
    return settings.local_mode or get_plan(plan_code).scheduling


def require_scheduling(plan_code: str | None) -> Plan:
    plan = get_plan(plan_code)
    if not can_schedule(plan_code):
        raise HTTPException(
            status_code=402,
            detail="Scheduled daily runs are a Pro feature. Upgrade to enable them.",
        )
    return plan

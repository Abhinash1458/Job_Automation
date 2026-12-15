"""Database models. Multi-user versions of what the CLI kept in profile.json + jobs.db."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint, true
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .database import Base


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(320), unique=True, index=True, nullable=False)
    hashed_password: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    # --- Phase 3: subscription tier ---
    plan: Mapped[str] = mapped_column(String(20), default="free")  # free | pro
    plan_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    plan_expires: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    profile: Mapped["Profile | None"] = relationship(
        back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
    runs: Mapped[list["MatchRun"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )
    payments: Mapped[list["Payment"]] = relationship(
        back_populates="user", cascade="all, delete-orphan"
    )


class Payment(Base):
    """A Razorpay order/subscription payment attempt for a plan upgrade."""

    __tablename__ = "payments"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    plan_code: Mapped[str] = mapped_column(String(20))
    order_id: Mapped[str] = mapped_column(String(120), default="")     # razorpay order id
    payment_id: Mapped[str] = mapped_column(String(120), default="")   # razorpay payment id
    amount_paise: Mapped[int] = mapped_column(Integer, default=0)
    status: Mapped[str] = mapped_column(String(20), default="created")  # created|paid|failed
    is_mock: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    user: Mapped["User"] = relationship(back_populates="payments")


class Profile(Base):
    """The parsed resume for a user (replaces the single global profile.json)."""

    __tablename__ = "profiles"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), unique=True, index=True)
    resume_filename: Mapped[str] = mapped_column(String(255), default="")
    resume_path: Mapped[str] = mapped_column(String(1024), default="")
    # The file itself. Free hosts wipe the disk, so the copy at resume_path may be gone.
    resume_file: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True, deferred=True)
    data: Mapped[str] = mapped_column(Text, default="{}")  # JSON string of parsed profile
    # JSON: complete, word-for-word copy of the CV (cv_tailor), made when first needed.
    full_cv: Mapped[str] = mapped_column(Text, default="", server_default="")
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )

    user: Mapped["User"] = relationship(back_populates="profile")


class MatchRun(Base):
    """One background 'find + score jobs' job for a user."""

    __tablename__ = "match_runs"

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    status: Mapped[str] = mapped_column(String(20), default="pending")  # pending|running|done|error
    keywords: Mapped[str] = mapped_column(String(500), default="")
    location: Mapped[str] = mapped_column(String(200), default="")
    total: Mapped[int] = mapped_column(Integer, default=0)
    scored: Mapped[int] = mapped_column(Integer, default=0)
    error: Mapped[str] = mapped_column(Text, default="")
    kind: Mapped[str] = mapped_column(String(10), default="search", server_default="search")  # search|daily|sites
    new_jobs: Mapped[int] = mapped_column(Integer, default=0, server_default="0")  # not seen before
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    user: Mapped["User"] = relationship(back_populates="runs")
    matches: Mapped[list["Match"]] = relationship(
        back_populates="run", cascade="all, delete-orphan"
    )


class Match(Base):
    """A scored job for a user (multi-user version of a jobs.db row)."""

    __tablename__ = "matches"

    id: Mapped[int] = mapped_column(primary_key=True)
    run_id: Mapped[int] = mapped_column(ForeignKey("match_runs.id"), index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    url: Mapped[str] = mapped_column(String(1024))
    title: Mapped[str] = mapped_column(String(500), default="")
    company: Mapped[str] = mapped_column(String(300), default="")
    location: Mapped[str] = mapped_column(String(300), default="")
    source: Mapped[str] = mapped_column(String(100), default="")
    description: Mapped[str] = mapped_column(Text, default="")  # posting text (for tailoring)
    score: Mapped[int] = mapped_column(Integer, default=0)
    verdict: Mapped[str] = mapped_column(String(20), default="")
    reasons: Mapped[str] = mapped_column(Text, default="[]")   # JSON string
    missing: Mapped[str] = mapped_column(Text, default="[]")   # JSON string
    breakdown: Mapped[str] = mapped_column(Text, default="[]")  # JSON: match-engine factors
    status: Mapped[str] = mapped_column(String(20), default="new")  # new|approved|applied|rejected
    # Tailored application packet (generated on demand via src/tailor.py).
    cover_letter: Mapped[str] = mapped_column(Text, default="")
    pitch: Mapped[str] = mapped_column(Text, default="")
    answers: Mapped[str] = mapped_column(Text, default="[]")   # JSON: [{question, answer}]
    cv: Mapped[str] = mapped_column(Text, default="", server_default="")  # JSON: cv_tailor record
    packet_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    posted: Mapped[str] = mapped_column(String(60), default="", server_default="")  # as the source gave it
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)

    run: Mapped["MatchRun"] = relationship(back_populates="matches")


class Application(Base):
    """A job the user decided to apply to, tracked from preparation to submission.

    queued -> preparing -> ready -> opened -> submitted   (or failed / skipped)
    Only the user moves it to `submitted`: the app never presses Submit.
    """

    __tablename__ = "applications"
    __table_args__ = (UniqueConstraint("user_id", "match_id", name="uq_application_user_match"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    match_id: Mapped[int] = mapped_column(ForeignKey("matches.id"), index=True)
    state: Mapped[str] = mapped_column(String(20), default="queued")
    note: Mapped[str] = mapped_column(Text, default="")
    auto: Mapped[bool] = mapped_column(Boolean, default=False)  # queued by the auto-prepare rule
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow
    )
    submitted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    match: Mapped["Match"] = relationship()


class DailyConfig(Base):
    """What a user's daily run searches for, and when."""

    __tablename__ = "daily_configs"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=False)
    run_at: Mapped[str] = mapped_column(String(5), default="08:00")  # HH:MM in `timezone`
    timezone: Mapped[str] = mapped_column(String(60), default="Asia/Kolkata")
    roles: Mapped[str] = mapped_column(String(500), default="")  # comma-separated; "" = from CV
    cities: Mapped[str] = mapped_column(String(200), default="Bangalore, Hyderabad")
    company_type: Mapped[str] = mapped_column(String(20), default="product")
    job_type: Mapped[str] = mapped_column(String(20), default="any")
    last_date: Mapped[str] = mapped_column(String(10), default="")  # local YYYY-MM-DD


class PortalConnection(Base):
    """A user's own login to a job site. Only the state lives here: the session is
    in that user's browser (the extension) or browser folder (LOCAL_MODE), and the
    password is never seen by the app."""

    __tablename__ = "portal_connections"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    portal: Mapped[str] = mapped_column(String(20), primary_key=True)
    # connecting | connected | login | blocked | error
    state: Mapped[str] = mapped_column(String(20), default="connecting")
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)  # include in the daily run
    note: Mapped[str] = mapped_column(String(300), default="")
    last_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class ApplySettings(Base):
    """How applications are prepared for one user."""

    __tablename__ = "apply_settings"

    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), primary_key=True)
    write_packet: Mapped[bool] = mapped_column(Boolean, default=True)
    adapt_cv: Mapped[bool] = mapped_column(Boolean, default=True, server_default=true())
    auto_prepare: Mapped[bool] = mapped_column(Boolean, default=False)
    min_score: Mapped[int] = mapped_column(Integer, default=80)
    max_per_day: Mapped[int] = mapped_column(Integer, default=5)
    phone: Mapped[str] = mapped_column(String(40), default="")
    linkedin_url: Mapped[str] = mapped_column(String(300), default="")
    portfolio_url: Mapped[str] = mapped_column(String(300), default="")

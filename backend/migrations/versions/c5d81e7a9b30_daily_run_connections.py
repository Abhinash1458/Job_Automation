"""daily run config, job site connections, run kind/new count

Revision ID: c5d81e7a9b30
Revises: b7e20d4f6c18
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "c5d81e7a9b30"
down_revision: Union[str, None] = "b7e20d4f6c18"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    bind = op.get_bind()
    with op.batch_alter_table("match_runs") as b:
        b.add_column(sa.Column("kind", sa.String(10), nullable=False, server_default="search"))
        b.add_column(sa.Column("new_jobs", sa.Integer(), nullable=False, server_default="0"))

    # init_db() may already have created these on app start.
    existing = sa.inspect(bind).get_table_names()
    if "daily_configs" not in existing:
        op.create_table(
            "daily_configs",
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), primary_key=True),
            sa.Column("enabled", sa.Boolean(), nullable=False),
            sa.Column("run_at", sa.String(5), nullable=False),
            sa.Column("timezone", sa.String(60), nullable=False),
            sa.Column("roles", sa.String(500), nullable=False),
            sa.Column("cities", sa.String(200), nullable=False),
            sa.Column("company_type", sa.String(20), nullable=False),
            sa.Column("job_type", sa.String(20), nullable=False),
            sa.Column("last_date", sa.String(10), nullable=False),
        )
    if "portal_connections" not in existing:
        op.create_table(
            "portal_connections",
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), primary_key=True),
            sa.Column("portal", sa.String(20), primary_key=True),
            sa.Column("state", sa.String(20), nullable=False),
            sa.Column("enabled", sa.Boolean(), nullable=False),
            sa.Column("note", sa.String(300), nullable=False),
            sa.Column("last_count", sa.Integer(), nullable=True),
            sa.Column("checked_at", sa.DateTime(timezone=True), nullable=True),
        )

    # Carry over anyone who had the old UTC-hour schedule switched on.
    users = sa.table("users", sa.column("id"), sa.column("schedule_enabled"),
                     sa.column("schedule_hour_utc"), sa.column("last_scheduled_date"))
    daily = sa.table("daily_configs", *[sa.column(c) for c in (
        "user_id", "enabled", "run_at", "timezone", "roles", "cities", "company_type",
        "job_type", "last_date")])
    for uid, hour, last in bind.execute(sa.select(
            users.c.id, users.c.schedule_hour_utc, users.c.last_scheduled_date
    ).where(users.c.schedule_enabled == sa.true())).all():
        bind.execute(daily.insert().values(
            user_id=uid, enabled=True, run_at=f"{hour:02d}:00", timezone="UTC", roles="",
            cities="Bangalore, Hyderabad", company_type="gcc", job_type="any", last_date=last))
    with op.batch_alter_table("users") as b:
        b.drop_column("schedule_enabled")
        b.drop_column("schedule_hour_utc")
        b.drop_column("last_scheduled_date")


def downgrade() -> None:
    with op.batch_alter_table("users") as b:
        b.add_column(sa.Column("schedule_enabled", sa.Boolean(), nullable=False, server_default=sa.false()))
        b.add_column(sa.Column("schedule_hour_utc", sa.Integer(), nullable=False, server_default="1"))
        b.add_column(sa.Column("last_scheduled_date", sa.String(10), nullable=False, server_default=""))
    op.drop_table("portal_connections")
    op.drop_table("daily_configs")
    with op.batch_alter_table("match_runs") as b:
        b.drop_column("new_jobs")
        b.drop_column("kind")

"""applications, apply settings, match posted/packet dates

Revision ID: a3f1c9d20b77
Revises: d711a46f8947
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "a3f1c9d20b77"
down_revision: Union[str, None] = "d711a46f8947"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("matches") as b:
        b.add_column(sa.Column("packet_at", sa.DateTime(timezone=True), nullable=True))
        b.add_column(sa.Column("posted", sa.String(60), nullable=False, server_default=""))

    # init_db() may already have created these on app start.
    existing = sa.inspect(op.get_bind()).get_table_names()
    if "applications" not in existing:
        op.create_table(
            "applications",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), nullable=False),
            sa.Column("match_id", sa.Integer(), sa.ForeignKey("matches.id"), nullable=False),
            sa.Column("state", sa.String(20), nullable=False),
            sa.Column("note", sa.Text(), nullable=False),
            sa.Column("auto", sa.Boolean(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("submitted_at", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("user_id", "match_id", name="uq_application_user_match"),
        )
        op.create_index("ix_applications_user_id", "applications", ["user_id"])
        op.create_index("ix_applications_match_id", "applications", ["match_id"])
    if "apply_settings" not in existing:
        op.create_table(
            "apply_settings",
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id"), primary_key=True),
            sa.Column("write_packet", sa.Boolean(), nullable=False),
            sa.Column("auto_prepare", sa.Boolean(), nullable=False),
            sa.Column("min_score", sa.Integer(), nullable=False),
            sa.Column("max_per_day", sa.Integer(), nullable=False),
            sa.Column("phone", sa.String(40), nullable=False),
            sa.Column("linkedin_url", sa.String(300), nullable=False),
            sa.Column("portfolio_url", sa.String(300), nullable=False),
        )


def downgrade() -> None:
    op.drop_table("apply_settings")
    op.drop_table("applications")
    with op.batch_alter_table("matches") as b:
        b.drop_column("posted")
        b.drop_column("packet_at")

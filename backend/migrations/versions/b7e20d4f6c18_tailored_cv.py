"""full CV copy, CV adapted per match, setting for it

Revision ID: b7e20d4f6c18
Revises: a3f1c9d20b77
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "b7e20d4f6c18"
down_revision: Union[str, None] = "a3f1c9d20b77"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    with op.batch_alter_table("profiles") as b:
        b.add_column(sa.Column("full_cv", sa.Text(), nullable=False, server_default=""))
    with op.batch_alter_table("matches") as b:
        b.add_column(sa.Column("cv", sa.Text(), nullable=False, server_default=""))
    with op.batch_alter_table("apply_settings") as b:
        b.add_column(sa.Column("adapt_cv", sa.Boolean(), nullable=False, server_default=sa.true()))


def downgrade() -> None:
    with op.batch_alter_table("apply_settings") as b:
        b.drop_column("adapt_cv")
    with op.batch_alter_table("matches") as b:
        b.drop_column("cv")
    with op.batch_alter_table("profiles") as b:
        b.drop_column("full_cv")

"""keep the uploaded CV file in the database

Revision ID: d94b6c2e1f55
Revises: c5d81e7a9b30
"""
import sqlalchemy as sa
from alembic import op

revision = "d94b6c2e1f55"
down_revision = "c5d81e7a9b30"
branch_labels = None
depends_on = None


def upgrade() -> None:
    with op.batch_alter_table("profiles") as batch:
        batch.add_column(sa.Column("resume_file", sa.LargeBinary(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("profiles") as batch:
        batch.drop_column("resume_file")

"""add templates_settings singleton table

Adds the singleton (id=1) table that backs the Templates tab of the
Settings modal. Mirrors `daily_notes_settings` in shape since both pages
store a folder + a date/time format string.

Revision ID: templates_settings_001
Revises: phase_b_persistence_001
Create Date: 2026-05-25 10:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "templates_settings_001"
down_revision: Union[str, None] = "phase_b_persistence_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "templates_settings",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "folder",
            sa.String(length=255),
            nullable=False,
            server_default=sa.text("''"),
        ),
        sa.Column(
            "date_format",
            sa.String(length=80),
            nullable=False,
            server_default=sa.text("'YYYY-MM-DD'"),
        ),
        sa.Column(
            "time_format",
            sa.String(length=80),
            nullable=False,
            server_default=sa.text("'HH:mm'"),
        ),
        sa.Column(
            "created_at",
            sa.DateTime(),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
    )


def downgrade() -> None:
    op.drop_table("templates_settings")

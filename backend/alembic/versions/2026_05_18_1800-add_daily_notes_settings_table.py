"""add_daily_notes_settings_table

Revision ID: add_daily_notes_settings_001
Revises: add_appearance_settings_001
Create Date: 2026-05-18 18:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "add_daily_notes_settings_001"
down_revision: Union[str, None] = "add_appearance_settings_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "daily_notes_settings",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),

        sa.Column("date_format", sa.String(length=80), nullable=False, server_default="YYYY-MM-DD"),
        sa.Column("new_file_location", sa.String(length=255), nullable=False, server_default=""),
        sa.Column("template_file_location", sa.String(length=255), nullable=False, server_default=""),

        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_daily_notes_settings")),
    )


def downgrade() -> None:
    op.drop_table("daily_notes_settings")

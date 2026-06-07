"""add_quick_switcher_settings_table

Revision ID: add_quick_switcher_settings_001
Revises: add_page_preview_settings_001
Create Date: 2026-05-18 20:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "add_quick_switcher_settings_001"
down_revision: Union[str, None] = "add_page_preview_settings_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "quick_switcher_settings",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),

        sa.Column("show_existing_only", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        sa.Column("show_attachments", sa.Boolean(), nullable=False, server_default=sa.text("1")),

        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_quick_switcher_settings")),
    )


def downgrade() -> None:
    op.drop_table("quick_switcher_settings")

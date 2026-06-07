"""add_page_preview_settings_table

Revision ID: add_page_preview_settings_001
Revises: add_daily_notes_settings_001
Create Date: 2026-05-18 19:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "add_page_preview_settings_001"
down_revision: Union[str, None] = "add_daily_notes_settings_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "page_preview_settings",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),

        sa.Column("search_backlinks_outgoing", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("reading_view", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        sa.Column("editing_view", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("tab_header", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("files", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("properties_view", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("bookmarks", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("outline", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("bases", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("graph_view", sa.Boolean(), nullable=False, server_default=sa.text("1")),

        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_page_preview_settings")),
    )


def downgrade() -> None:
    op.drop_table("page_preview_settings")

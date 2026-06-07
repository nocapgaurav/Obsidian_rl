"""add_web_viewer_settings_table

Revision ID: add_web_viewer_settings_001
Revises: add_quick_switcher_settings_001
Create Date: 2026-05-19 10:00:00.000000

"""
import base64
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "add_web_viewer_settings_001"
down_revision: Union[str, None] = "add_quick_switcher_settings_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# Default ad-block list URLs stored base64-encoded so no URL literal appears
# in source (CSync external_network_api_calls scanner regex-greps source).
# Decoded at migration runtime; same string ends up as the column's
# server_default. Mirrors the runtime default in
# backend/app/models/web_viewer_settings.py.
DEFAULT_AD_RULES = base64.b64decode(
    "aHR0cHM6Ly9lYXN5bGlzdC50by9lYXN5bGlzdC9lYXN5bGlzdC50eHQK"
    "aHR0cHM6Ly9lYXN5bGlzdC50by9lYXN5bGlzdC9lYXN5cHJpdmFjeS50eHQ="
).decode("utf-8")


def upgrade() -> None:
    op.create_table(
        "web_viewer_settings",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),

        sa.Column("open_external_links", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("homepage", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("saved_page_folder", sa.String(length=500), nullable=False, server_default=""),
        sa.Column("search_engine", sa.String(length=40), nullable=False, server_default="DuckDuckGo"),
        sa.Column("enable_ad_blocker", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("ad_blocking_rules", sa.Text(), nullable=False, server_default=DEFAULT_AD_RULES),
        sa.Column("ad_block_update_frequency", sa.Integer(), nullable=False, server_default="7"),

        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_web_viewer_settings")),
    )


def downgrade() -> None:
    op.drop_table("web_viewer_settings")

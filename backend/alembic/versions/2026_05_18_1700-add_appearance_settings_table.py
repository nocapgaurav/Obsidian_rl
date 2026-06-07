"""add_appearance_settings_table

Revision ID: add_appearance_settings_001
Revises: add_files_links_settings_001
Create Date: 2026-05-18 17:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "add_appearance_settings_001"
down_revision: Union[str, None] = "add_files_links_settings_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "appearance_settings",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),

        sa.Column("base_color_scheme", sa.String(length=20), nullable=False, server_default="Dark"),
        sa.Column("accent_color", sa.String(length=9), nullable=False, server_default="#7f6df2"),
        sa.Column("theme", sa.String(length=80), nullable=False, server_default="Default"),

        sa.Column("inline_title", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("show_tab_title_bar", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("show_ribbon", sa.Boolean(), nullable=False, server_default=sa.text("1")),

        sa.Column("font_size", sa.Integer(), nullable=False, server_default="16"),
        sa.Column("quick_font_size_adjustment", sa.Boolean(), nullable=False, server_default=sa.text("0")),

        sa.Column("zoom_level", sa.Integer(), nullable=False, server_default="100"),
        sa.Column("native_menus", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        sa.Column("window_frame_style", sa.String(length=40), nullable=False, server_default="Hidden (default)"),
        sa.Column("hardware_acceleration", sa.Boolean(), nullable=False, server_default=sa.text("1")),

        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_appearance_settings")),
    )


def downgrade() -> None:
    op.drop_table("appearance_settings")

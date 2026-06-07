"""add_editor_settings_table

Revision ID: add_editor_settings_001
Revises: add_user_settings_001
Create Date: 2026-05-18 15:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "add_editor_settings_001"
down_revision: Union[str, None] = "add_user_settings_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "editor_settings",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),

        # Top
        sa.Column("always_focus_new_tabs", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("default_view_new_tabs", sa.String(length=40), nullable=False, server_default="Editing view"),
        sa.Column("default_editing_mode", sa.String(length=40), nullable=False, server_default="Live Preview"),
        sa.Column("show_editing_mode_status_bar", sa.Boolean(), nullable=False, server_default=sa.text("1")),

        # Display
        sa.Column("readable_line_length", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("strict_line_breaks", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        sa.Column("properties_in_document", sa.String(length=20), nullable=False, server_default="Visible"),
        sa.Column("fold_heading", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("fold_indent", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("line_numbers", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        sa.Column("indentation_guides", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("rtl", sa.Boolean(), nullable=False, server_default=sa.text("0")),

        # Behavior
        sa.Column("spellcheck", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column(
            "spellcheck_languages_json",
            sa.Text(),
            nullable=False,
            server_default='["English (United States)"]',
        ),
        sa.Column("auto_pair_brackets", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("auto_pair_markdown_syntax", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("smart_lists", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("indent_using_tabs", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("indent_visual_width", sa.Integer(), nullable=False, server_default="4"),

        # Advanced
        sa.Column("convert_pasted_html", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("vim_key_bindings", sa.Boolean(), nullable=False, server_default=sa.text("0")),

        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_editor_settings")),
    )


def downgrade() -> None:
    op.drop_table("editor_settings")

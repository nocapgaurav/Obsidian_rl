"""add_files_links_settings_table

Revision ID: add_files_links_settings_001
Revises: add_editor_settings_001
Create Date: 2026-05-18 16:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "add_files_links_settings_001"
down_revision: Union[str, None] = "add_editor_settings_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "files_links_settings",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),

        # Top
        sa.Column("default_file_to_open", sa.String(length=40), nullable=False, server_default="Last opened"),
        sa.Column("default_location_new_notes", sa.String(length=80), nullable=False, server_default="Vault folder"),
        sa.Column("default_location_new_attachments", sa.String(length=80), nullable=False, server_default="Vault folder"),

        # Links
        sa.Column("new_link_format", sa.String(length=40), nullable=False, server_default="Shortest path when possible"),
        sa.Column("auto_update_internal_links", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("use_wikilinks", sa.Boolean(), nullable=False, server_default=sa.text("1")),
        sa.Column("show_all_file_types", sa.Boolean(), nullable=False, server_default=sa.text("0")),

        # Trash
        sa.Column("confirm_before_delete", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        sa.Column("delete_attachments_behavior", sa.String(length=20), nullable=False, server_default="Ask each time"),
        sa.Column("deleted_files_action", sa.String(length=40), nullable=False, server_default="Move to system trash"),

        # Advanced
        sa.Column("override_config_folder", sa.String(length=200), nullable=False, server_default=".obsidian"),
        sa.Column("allow_uri_callbacks", sa.Boolean(), nullable=False, server_default=sa.text("0")),

        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_files_links_settings")),
    )


def downgrade() -> None:
    op.drop_table("files_links_settings")

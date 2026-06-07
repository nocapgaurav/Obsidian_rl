"""add new_notes_folder + new_attachments_folder to files_links_settings

Surfaces the "In the folder specified below" branch of the Default
location dropdowns by giving each one a persisted folder path. Empty
string default keeps the column populated for existing rows and means
"unset" — the create endpoint ignores the field unless the matching
parent mode is "In the folder specified below".

Revision ID: files_links_folders_001
Revises: command_palette_settings_001
Create Date: 2026-05-27 11:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "files_links_folders_001"
down_revision: Union[str, None] = "command_palette_settings_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        "files_links_settings",
        sa.Column(
            "new_notes_folder",
            sa.String(length=500),
            nullable=False,
            server_default=sa.text("''"),
        ),
    )
    op.add_column(
        "files_links_settings",
        sa.Column(
            "new_attachments_folder",
            sa.String(length=500),
            nullable=False,
            server_default=sa.text("''"),
        ),
    )


def downgrade() -> None:
    op.drop_column("files_links_settings", "new_attachments_folder")
    op.drop_column("files_links_settings", "new_notes_folder")

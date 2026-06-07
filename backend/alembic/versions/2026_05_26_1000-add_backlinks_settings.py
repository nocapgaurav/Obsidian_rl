"""add backlinks_settings singleton table

Adds the singleton (id=1) table that backs the Backlinks core-plugin tab
of the Settings modal. Currently one field — `show_at_bottom_of_notes`
— gating the in-document "Linked mentions" / "Unlinked mentions" section
that EditorPane renders below each markdown note.

Revision ID: backlinks_settings_001
Revises: templates_settings_001
Create Date: 2026-05-26 10:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "backlinks_settings_001"
down_revision: Union[str, None] = "templates_settings_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "backlinks_settings",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "show_at_bottom_of_notes",
            sa.Boolean(),
            nullable=False,
            # SQLite stores booleans as 0/1; this matches the pattern used
            # by every other settings table in the codebase.
            server_default=sa.text("1"),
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
    op.drop_table("backlinks_settings")

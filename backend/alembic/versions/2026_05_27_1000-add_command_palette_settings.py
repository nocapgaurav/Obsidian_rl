"""add command_palette_settings singleton table

Adds the singleton (id=1) table that persists the user's pinned-command
order from the Settings → Command palette page. JSON-encoded list keeps
the order intact across PATCHes; the previous implementation only
remembered the pinned list in React state and lost it on page refresh.

Revision ID: command_palette_settings_001
Revises: backlinks_settings_001
Create Date: 2026-05-27 10:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "command_palette_settings_001"
down_revision: Union[str, None] = "backlinks_settings_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "command_palette_settings",
        sa.Column("id", sa.Integer(), primary_key=True, autoincrement=True),
        sa.Column(
            "pinned_command_ids",
            sa.Text(),
            nullable=False,
            # Default to an empty JSON array — the GET endpoint parses this
            # back to `[]` so first-load is well-defined.
            server_default=sa.text("'[]'"),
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
    op.drop_table("command_palette_settings")

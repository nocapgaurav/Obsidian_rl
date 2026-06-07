"""add phase b persistence tables

Adds four new tables and one column so the following user-action state
moves from localStorage to the database:

  - hotkey_overrides       (one row per command_id whose binding the user changed)
  - search_preferences     (singleton id=1, sort order + UI toggles)
  - search_history         (one row per committed search query, newest first)
  - canvas_settings        (singleton id=1, snap/read-only toggles)
  - user_settings.skip_delete_confirm  (new boolean column)

Revision ID: phase_b_persistence_001
Revises: add_search_bookmarks_001
Create Date: 2026-05-24 10:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "phase_b_persistence_001"
down_revision: Union[str, None] = "add_search_bookmarks_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # ── hotkey_overrides ───────────────────────────────────────────────
    op.create_table(
        "hotkey_overrides",
        sa.Column("command_id", sa.String(length=128), nullable=False),
        sa.Column("bindings_json", sa.Text(), nullable=True),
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
        sa.PrimaryKeyConstraint("command_id", name=op.f("pk_hotkey_overrides")),
    )

    # ── search_preferences (singleton) ─────────────────────────────────
    op.create_table(
        "search_preferences",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column(
            "sort_order",
            sa.String(length=20),
            nullable=False,
            server_default="name-asc",
        ),
        sa.Column(
            "collapse_results",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "show_more_context",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("0"),
        ),
        sa.Column(
            "explain_search_terms",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("0"),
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
        sa.PrimaryKeyConstraint("id", name=op.f("pk_search_preferences")),
    )

    # ── search_history ─────────────────────────────────────────────────
    op.create_table(
        "search_history",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("query", sa.Text(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(),
            nullable=False,
            server_default=sa.text("CURRENT_TIMESTAMP"),
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_search_history")),
    )
    op.create_index(
        op.f("ix_search_history_created_at"),
        "search_history",
        ["created_at"],
        unique=False,
    )

    # ── canvas_settings (singleton) ────────────────────────────────────
    op.create_table(
        "canvas_settings",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column(
            "snap_to_grid", sa.Boolean(), nullable=False, server_default=sa.text("1")
        ),
        sa.Column(
            "snap_to_objects",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("1"),
        ),
        sa.Column(
            "read_only", sa.Boolean(), nullable=False, server_default=sa.text("0")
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
        sa.PrimaryKeyConstraint("id", name=op.f("pk_canvas_settings")),
    )

    # ── user_settings.skip_delete_confirm ──────────────────────────────
    # SQLite doesn't support ALTER COLUMN with defaults reliably; batch_alter
    # is the safe path.
    with op.batch_alter_table("user_settings") as batch_op:
        batch_op.add_column(
            sa.Column(
                "skip_delete_confirm",
                sa.Boolean(),
                nullable=False,
                server_default=sa.text("0"),
            )
        )


def downgrade() -> None:
    with op.batch_alter_table("user_settings") as batch_op:
        batch_op.drop_column("skip_delete_confirm")

    op.drop_table("canvas_settings")
    op.drop_index(
        op.f("ix_search_history_created_at"), table_name="search_history"
    )
    op.drop_table("search_history")
    op.drop_table("search_preferences")
    op.drop_table("hotkey_overrides")

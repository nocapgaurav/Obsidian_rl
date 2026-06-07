"""add_bookmark_groups

Revision ID: add_bm_groups_001
Revises: add_vault_001
Create Date: 2026-05-19 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "add_bm_groups_001"
down_revision: Union[str, None] = "add_vault_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "bookmark_groups",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False, server_default="Untitled group"),
        sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_bookmark_groups")),
    )
    with op.batch_alter_table("bookmark_groups", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_bookmark_groups_order_index"), ["order_index"], unique=False
        )

    with op.batch_alter_table("bookmarks", schema=None) as batch_op:
        batch_op.add_column(
            sa.Column("group_id", sa.Integer(), nullable=True),
        )
        batch_op.add_column(
            sa.Column("title", sa.String(length=512), nullable=True),
        )
        batch_op.create_index(batch_op.f("ix_bookmarks_group_id"), ["group_id"], unique=False)
        batch_op.create_foreign_key(
            op.f("fk_bookmarks_group_id_bookmark_groups"),
            "bookmark_groups",
            ["group_id"],
            ["id"],
            ondelete="CASCADE",
        )


def downgrade() -> None:
    with op.batch_alter_table("bookmarks", schema=None) as batch_op:
        batch_op.drop_constraint(
            op.f("fk_bookmarks_group_id_bookmark_groups"), type_="foreignkey"
        )
        batch_op.drop_index(batch_op.f("ix_bookmarks_group_id"))
        batch_op.drop_column("title")
        batch_op.drop_column("group_id")
    op.drop_table("bookmark_groups")

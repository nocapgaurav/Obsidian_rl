"""add_vault_and_bookmarks

Revision ID: add_vault_001
Revises: add_db_changelog_001
Create Date: 2026-05-18 14:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "add_vault_001"
down_revision: Union[str, None] = "add_db_changelog_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "vault_items",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("path", sa.String(length=1024), nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("parent_path", sa.String(length=1024), nullable=False, server_default=""),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("content", sa.Text(), nullable=True),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_vault_items")),
        sa.UniqueConstraint("path", name="uq_vault_items_path"),
    )
    with op.batch_alter_table("vault_items", schema=None) as batch_op:
        batch_op.create_index(batch_op.f("ix_vault_items_path"), ["path"], unique=False)
        batch_op.create_index(batch_op.f("ix_vault_items_name"), ["name"], unique=False)
        batch_op.create_index(batch_op.f("ix_vault_items_parent_path"), ["parent_path"], unique=False)
        batch_op.create_index(batch_op.f("ix_vault_items_kind"), ["kind"], unique=False)

    op.create_table(
        "bookmarks",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("vault_item_id", sa.Integer(), nullable=False),
        sa.Column("order_index", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.ForeignKeyConstraint(
            ["vault_item_id"],
            ["vault_items.id"],
            name=op.f("fk_bookmarks_vault_item_id_vault_items"),
            ondelete="CASCADE",
        ),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_bookmarks")),
    )
    with op.batch_alter_table("bookmarks", schema=None) as batch_op:
        batch_op.create_index(
            batch_op.f("ix_bookmarks_vault_item_id"), ["vault_item_id"], unique=False
        )


def downgrade() -> None:
    op.drop_table("bookmarks")
    op.drop_table("vault_items")

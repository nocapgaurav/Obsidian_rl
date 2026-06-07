"""add search bookmarks

Adds `kind` (default 'file') and `query` columns to the `bookmarks` table so
the same table can store both file bookmarks (the existing kind) and saved
search-query bookmarks. Makes `vault_item_id` nullable since search-kind
bookmarks don't point at a vault item.

Revision ID: add_search_bookmarks_001
Revises: add_prop_types_001
Create Date: 2026-05-23 10:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "add_search_bookmarks_001"
down_revision: Union[str, None] = "add_prop_types_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    # SQLite doesn't support ALTER COLUMN, so we use batch_alter_table to
    # rebuild the table with the new shape. The migration preserves every
    # existing row (defaulting kind='file', query=NULL).
    with op.batch_alter_table("bookmarks", recreate="always") as batch_op:
        batch_op.alter_column(
            "vault_item_id",
            existing_type=sa.Integer(),
            nullable=True,
        )
        batch_op.add_column(
            sa.Column(
                "kind",
                sa.String(length=16),
                nullable=False,
                server_default="file",
            )
        )
        batch_op.add_column(sa.Column("query", sa.Text(), nullable=True))


def downgrade() -> None:
    with op.batch_alter_table("bookmarks", recreate="always") as batch_op:
        batch_op.drop_column("query")
        batch_op.drop_column("kind")
        batch_op.alter_column(
            "vault_item_id",
            existing_type=sa.Integer(),
            nullable=False,
        )

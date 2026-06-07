"""add_vault_id_to_vault_items

Phase 2 of vault switching — make every vault item belong to a specific
vault. Adds nullable `vault_id` columns to `vault_items`, `bookmarks`, and
`bookmark_groups`, ensures a kepano vault row exists (id=1), and backfills
all existing rows to point at it.

Revision ID: add_vault_id_001
Revises: add_vaults_001
Create Date: 2026-05-20 11:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "add_vault_id_001"
down_revision: Union[str, None] = "add_vaults_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


# Cosmetic placeholder values used only for the migration-time seed row.
# The proper display name + path are upserted later by
# `scripts/seeds/seed_vaults.py`. Keep these portable (no machine-specific
# absolute paths) so cross-contributor checkouts stay clean.
KEPANO_NAME = "kepano"
KEPANO_PATH = "<repo>/backend/seed_data/vaults/kepano"


def upgrade() -> None:
    bind = op.get_bind()

    # Guarantee a kepano row at id=1 so backfilled rows have a valid FK
    # target. INSERT OR IGNORE keeps the migration idempotent.
    bind.execute(
        sa.text(
            "INSERT OR IGNORE INTO vaults (id, name, path, is_active, created_at, updated_at) "
            "VALUES (1, :name, :path, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
        ),
        {"name": KEPANO_NAME, "path": KEPANO_PATH},
    )

    # vault_items.vault_id — also swap the old path-only unique constraint
    # for a composite (path, vault_id) so different vaults can hold notes
    # with the same path.
    with op.batch_alter_table("vault_items") as batch_op:
        batch_op.add_column(
            sa.Column("vault_id", sa.Integer(), nullable=True, server_default="1")
        )
        batch_op.create_index("ix_vault_items_vault_id", ["vault_id"], unique=False)
        batch_op.drop_constraint("uq_vault_items_path", type_="unique")
        batch_op.create_unique_constraint(
            "uq_vault_items_path_vault", ["path", "vault_id"]
        )
    bind.execute(sa.text("UPDATE vault_items SET vault_id = 1 WHERE vault_id IS NULL"))

    # bookmarks.vault_id
    with op.batch_alter_table("bookmarks") as batch_op:
        batch_op.add_column(
            sa.Column("vault_id", sa.Integer(), nullable=True, server_default="1")
        )
        batch_op.create_index("ix_bookmarks_vault_id", ["vault_id"], unique=False)
    bind.execute(sa.text("UPDATE bookmarks SET vault_id = 1 WHERE vault_id IS NULL"))

    # bookmark_groups.vault_id
    with op.batch_alter_table("bookmark_groups") as batch_op:
        batch_op.add_column(
            sa.Column("vault_id", sa.Integer(), nullable=True, server_default="1")
        )
        batch_op.create_index(
            "ix_bookmark_groups_vault_id", ["vault_id"], unique=False
        )
    bind.execute(
        sa.text("UPDATE bookmark_groups SET vault_id = 1 WHERE vault_id IS NULL")
    )


def downgrade() -> None:
    with op.batch_alter_table("bookmark_groups") as batch_op:
        batch_op.drop_index("ix_bookmark_groups_vault_id")
        batch_op.drop_column("vault_id")
    with op.batch_alter_table("bookmarks") as batch_op:
        batch_op.drop_index("ix_bookmarks_vault_id")
        batch_op.drop_column("vault_id")
    with op.batch_alter_table("vault_items") as batch_op:
        batch_op.drop_index("ix_vault_items_vault_id")
        batch_op.drop_column("vault_id")

"""add vault_property_types

Persistent user-set property types for the All-Properties right-sidebar pane.
When a row is absent for a given (name, vault_id), the API infers the type
from the first value it sees in any note's frontmatter.

Revision ID: add_prop_types_001
Revises: add_vault_id_001
Create Date: 2026-05-22 10:00:00.000000

"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "add_prop_types_001"
down_revision: Union[str, None] = "add_vault_id_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "vault_property_types",
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("vault_id", sa.Integer(), nullable=False),
        sa.Column("type", sa.String(length=16), nullable=False),
        sa.Column(
            "updated_at",
            sa.DateTime(),
            nullable=False,
            server_default=sa.func.current_timestamp(),
        ),
        sa.PrimaryKeyConstraint("name", "vault_id", name="pk_vault_property_types"),
    )

    # Seed Obsidian's built-in defaults for the bootstrap vault (id=1) so the
    # All-Properties pane shows them even on a fresh vault with no frontmatter.
    bind = op.get_bind()
    bind.execute(
        sa.text(
            "INSERT OR IGNORE INTO vault_property_types (name, vault_id, type, updated_at) "
            "VALUES "
            "('aliases', 1, 'list', CURRENT_TIMESTAMP), "
            "('cssclasses', 1, 'list', CURRENT_TIMESTAMP), "
            "('tags', 1, 'tags', CURRENT_TIMESTAMP)"
        )
    )


def downgrade() -> None:
    op.drop_table("vault_property_types")

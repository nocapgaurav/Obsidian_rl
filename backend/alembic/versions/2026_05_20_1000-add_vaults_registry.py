"""add_vaults_registry

Revision ID: add_vaults_001
Revises: add_web_viewer_settings_001
Create Date: 2026-05-20 10:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = "add_vaults_001"
down_revision: Union[str, None] = "add_web_viewer_settings_001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.create_table(
        "vaults",
        sa.Column("id", sa.Integer(), autoincrement=True, nullable=False),
        sa.Column("name", sa.String(length=255), nullable=False),
        sa.Column("path", sa.String(length=1024), nullable=False, server_default=""),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.text("0")),
        sa.Column("created_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.Column("updated_at", sa.DateTime(), nullable=False, server_default=sa.text("CURRENT_TIMESTAMP")),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_vaults")),
        sa.UniqueConstraint("name", name="uq_vaults_name"),
    )
    op.create_index(op.f("ix_vaults_name"), "vaults", ["name"], unique=False)
    op.create_index(op.f("ix_vaults_is_active"), "vaults", ["is_active"], unique=False)


def downgrade() -> None:
    op.drop_index(op.f("ix_vaults_is_active"), table_name="vaults")
    op.drop_index(op.f("ix_vaults_name"), table_name="vaults")
    op.drop_table("vaults")

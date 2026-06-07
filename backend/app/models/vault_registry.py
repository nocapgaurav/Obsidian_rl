"""Vault registry — the list of known vaults shown in the vault switcher.

Note: this PR ships the registry only. Vault items are still stored in the
flat `vault_items` table with no `vault_id` foreign key — switching the
active vault is metadata-only for now. Per-vault content isolation is a
follow-up.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Vault(Base):
    """A known vault entry. `is_active` is true on exactly one row at a time.

    `path` is metadata only (cosmetic display string for the manager modal);
    nothing on the backend reads from disk based on it.
    """

    __tablename__ = "vaults"
    __table_args__ = (UniqueConstraint("name", name="uq_vaults_name"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    path: Mapped[str] = mapped_column(String(1024), nullable=False, default="")
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False, index=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow
    )

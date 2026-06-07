"""User-set frontmatter property types, scoped to a vault.

A property's *type* (text / list / number / checkbox / date / datetime / tags /
automatic) is global within a vault — every note that uses the same property
name renders it with the same control. Without a row here, the All-Properties
endpoint infers the type from the first value it encounters.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Integer, PrimaryKeyConstraint, String
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class PropertyType(Base):
    __tablename__ = "vault_property_types"
    __table_args__ = (
        PrimaryKeyConstraint("name", "vault_id", name="pk_vault_property_types"),
    )

    name: Mapped[str] = mapped_column(String(255), nullable=False)
    vault_id: Mapped[int] = mapped_column(Integer, nullable=False)
    type: Mapped[str] = mapped_column(String(16), nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow
    )

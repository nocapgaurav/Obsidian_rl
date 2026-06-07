"""Canvas settings — singleton row (id=1) for the Canvas view's toggles.

Replaces the localStorage-only `obs:canvas-settings` store so the user's
snap/read-only preferences survive cache clears and (eventually) cross
devices.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class CanvasSettings(Base):
    """Singleton row for global Canvas preferences."""

    __tablename__ = "canvas_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    snap_to_grid: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    snap_to_objects: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    read_only: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    created_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=datetime.utcnow,
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=datetime.utcnow,
        onupdate=datetime.utcnow,
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
    )

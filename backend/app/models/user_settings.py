"""User settings model — a singleton row (id=1) for the current user's app preferences."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class UserSettings(Base):
    """Singleton row holding the current user's Settings-modal state."""

    __tablename__ = "user_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="User")
    email: Mapped[str] = mapped_column(String(255), nullable=False, default="user@example.com")
    auto_updates_enabled: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    language: Mapped[str] = mapped_column(String(50), nullable=False, default="English")
    has_catalyst_license: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    has_commercial_license: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    # "Don't ask again" preference for the delete-file confirmation dialog.
    # Previously persisted as `localStorage["obs:skipDeleteConfirm"]`.
    skip_delete_confirm: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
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
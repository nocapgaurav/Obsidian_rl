"""Daily-notes settings model — singleton row (id=1) for the Daily notes tab."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class DailyNotesSettings(Base):
    """Singleton row holding the user's Daily-notes-tab preferences."""

    __tablename__ = "daily_notes_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    date_format: Mapped[str] = mapped_column(
        String(80), nullable=False, default="YYYY-MM-DD"
    )
    new_file_location: Mapped[str] = mapped_column(
        String(255), nullable=False, default=""
    )
    template_file_location: Mapped[str] = mapped_column(
        String(255), nullable=False, default=""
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

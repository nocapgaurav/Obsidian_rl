"""Templates settings model — singleton row (id=1) for the Templates tab."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class TemplatesSettings(Base):
    """Singleton row holding the user's Templates-tab preferences.

    Mirrors `DailyNotesSettings` since both pages share the same shape
    (folder + date/time format strings). Kept separate so the two settings
    domains don't share a row — the Templates plugin and Daily-notes plugin
    are distinct in Obsidian and need independent persistence.
    """

    __tablename__ = "templates_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Vault-relative path to the folder whose files are usable as templates.
    # Empty string = templates feature is "configured" but no folder picked
    # yet (matches Obsidian's default).
    folder: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    # moment.js-style format string consumed by `{{date}}` substitution.
    date_format: Mapped[str] = mapped_column(
        String(80), nullable=False, default="YYYY-MM-DD"
    )
    # Same, for `{{time}}`.
    time_format: Mapped[str] = mapped_column(
        String(80), nullable=False, default="HH:mm"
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

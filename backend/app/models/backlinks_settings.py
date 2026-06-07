"""Backlinks plugin settings — singleton row (id=1) for Settings → Backlinks."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class BacklinksSettings(Base):
    """Singleton row holding the user's Backlinks core-plugin preferences.

    Currently a single toggle — "Show backlinks at the bottom of notes" —
    matching what Obsidian's Backlinks plugin exposes. Stored in its own
    table so adding more options later (collapse-results, default sort,
    etc.) doesn't touch unrelated settings.
    """

    __tablename__ = "backlinks_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # When true, EditorPane renders a "Linked mentions" + "Unlinked mentions"
    # section below the note body for every markdown note. Default: True —
    # matches Obsidian's out-of-the-box behavior.
    show_at_bottom_of_notes: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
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

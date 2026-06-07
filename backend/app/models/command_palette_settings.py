"""Command palette settings — singleton row for Settings → Command palette."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Integer, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class CommandPaletteSettings(Base):
    """Singleton row holding the user's Command-palette preferences.

    Currently a single field — `pinned_command_ids`, a JSON-encoded list of
    command-id strings in display order. JSON-as-TEXT is the same storage
    pattern `hotkey_overrides.bindings_json` uses, so SQLite stays happy and
    we can preserve order trivially.
    """

    __tablename__ = "command_palette_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # JSON array of command id strings: '["editor:open-search", "..."]'.
    # Order matters — the array order is the user's chosen display order
    # (reorderable from the Settings page via drag-and-drop).
    pinned_command_ids: Mapped[str] = mapped_column(
        Text, nullable=False, default="[]"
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

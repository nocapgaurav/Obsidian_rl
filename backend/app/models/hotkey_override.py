"""Hotkey overrides — one row per command whose binding the user has changed.

Defaults live in the frontend's `PRIORITY_HOTKEYS` table. The user's deltas
are stored here so they survive across browsers and devices (replacing the
previous `localStorage["obs:hotkeys"]` store). Rows store the binding list
as a JSON-serialised string; a row with `bindings_json = NULL` means the
user explicitly cleared the default for that command.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class HotkeyOverride(Base):
    """One row per command_id whose binding deviates from the default."""

    __tablename__ = "hotkey_overrides"

    command_id: Mapped[str] = mapped_column(String(128), primary_key=True)
    # JSON-encoded list of KeyBinding objects, or NULL to mean "cleared".
    # KeyBinding shape (kept in sync with frontend lib/hotkeys.ts):
    #   { key: string; ctrl?: bool; shift?: bool; alt?: bool; meta?: bool }
    bindings_json: Mapped[str | None] = mapped_column(Text, nullable=True)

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

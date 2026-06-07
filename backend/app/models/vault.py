"""Vault items, bookmarks, and bookmark groups for the Obsidian clone."""

from __future__ import annotations

from datetime import datetime
from typing import Optional

from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

VaultKind = str  # one of: "folder" | "markdown" | "canvas" | "base"


class VaultItem(Base):
    """A folder or file inside the vault. Hierarchy is encoded via `parent_path`.

    Belongs to exactly one `Vault` via `vault_id` — every query that lists or
    reads items must filter by the currently-active vault, otherwise the
    user sees the wrong vault's content.
    """

    __tablename__ = "vault_items"
    __table_args__ = (UniqueConstraint("path", "vault_id", name="uq_vault_items_path_vault"),)

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    vault_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True, default=1)
    path: Mapped[str] = mapped_column(String(1024), nullable=False, index=True)
    name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    parent_path: Mapped[str] = mapped_column(
        String(1024), nullable=False, default="", index=True
    )
    kind: Mapped[VaultKind] = mapped_column(String(16), nullable=False, index=True)
    content: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow
    )


class BookmarkGroup(Base):
    """A named collection of bookmarks (e.g. 'Daily reads'). Scoped to one vault."""

    __tablename__ = "bookmark_groups"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    vault_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True, default=1)
    name: Mapped[str] = mapped_column(String(255), nullable=False, default="Untitled group")
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime, default=datetime.utcnow, onupdate=datetime.utcnow
    )


class Bookmark(Base):
    """A bookmark scoped to one vault. Mirrors Obsidian's `bookmarks.json`
    where `type` selects between bookmarks of different kinds.

    Two kinds today:
    - `file` — points at a `VaultItem`. `vault_item_id` is set, `query` is NULL.
    - `search` — stores a search query string. `query` is set, `vault_item_id`
      is NULL.

    Optionally belongs to a `BookmarkGroup`.
    """

    __tablename__ = "bookmarks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    vault_id: Mapped[int] = mapped_column(Integer, nullable=False, index=True, default=1)
    kind: Mapped[str] = mapped_column(
        String(16), nullable=False, default="file", server_default="file", index=True
    )
    vault_item_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("vault_items.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    query: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    group_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("bookmark_groups.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    title: Mapped[Optional[str]] = mapped_column(String(512), nullable=True)
    order_index: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

    vault_item: Mapped[Optional[VaultItem]] = relationship(VaultItem, lazy="joined")

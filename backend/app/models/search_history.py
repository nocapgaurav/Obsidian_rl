"""Search query history — one row per committed search.

Replaces the localStorage-only `obs-search-history` store. Pruning is done
at the service layer (latest 12 kept, matching the previous UI cap).
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import DateTime, Integer, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class SearchHistoryEntry(Base):
    """One committed search query in history. Newest first."""

    __tablename__ = "search_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    query: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime,
        default=datetime.utcnow,
        nullable=False,
        server_default=text("CURRENT_TIMESTAMP"),
    )

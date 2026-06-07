"""Search panel preferences — singleton row (id=1) for the left-sidebar Search.

Backs the UI toggles previously persisted in localStorage under
`obs-search-sort` and `obs-search-settings`. Promoting these to the database
makes them survive browser data clears and (eventually) follow the user
across devices.
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class SearchPreferences(Base):
    """Singleton row for the Search panel's UI preferences."""

    __tablename__ = "search_preferences"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # One of: name-asc | name-desc | updated-desc | updated-asc | created-desc | created-asc
    sort_order: Mapped[str] = mapped_column(
        String(20), nullable=False, default="name-asc"
    )
    collapse_results: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    show_more_context: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    explain_search_terms: Mapped[bool] = mapped_column(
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

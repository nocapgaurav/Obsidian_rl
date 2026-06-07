"""Page Preview plugin settings — singleton row (id=1).

Each boolean controls whether Ctrl+hover is required to trigger a page preview
in that specific surface. The defaults match what Obsidian ships out of the
box (everything on except Reading view).
"""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class PagePreviewSettings(Base):
    __tablename__ = "page_preview_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    search_backlinks_outgoing: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    reading_view: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    editing_view: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    tab_header: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    files: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    properties_view: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    bookmarks: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    outline: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    bases: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    graph_view: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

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

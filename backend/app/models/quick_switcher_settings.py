"""Quick switcher plugin settings — singleton row (id=1)."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class QuickSwitcherSettings(Base):
    """Singleton row holding the Quick switcher core-plugin preferences."""

    __tablename__ = "quick_switcher_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    show_existing_only: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )
    show_attachments: Mapped[bool] = mapped_column(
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

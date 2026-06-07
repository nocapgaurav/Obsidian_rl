"""Appearance settings model — singleton row (id=1) for the Appearance tab."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class AppearanceSettings(Base):
    """Singleton row holding the user's Appearance-tab preferences."""

    __tablename__ = "appearance_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Top — functional
    base_color_scheme: Mapped[str] = mapped_column(
        String(20), nullable=False, default="Dark"
    )
    accent_color: Mapped[str] = mapped_column(String(9), nullable=False, default="#7f6df2")
    theme: Mapped[str] = mapped_column(String(80), nullable=False, default="Default")

    # Interface — disabled in UI but persisted for completeness
    inline_title: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    show_tab_title_bar: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    show_ribbon: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    # Font — disabled
    font_size: Mapped[int] = mapped_column(Integer, nullable=False, default=16)
    quick_font_size_adjustment: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=False
    )

    # Advanced — disabled
    zoom_level: Mapped[int] = mapped_column(Integer, nullable=False, default=100)
    native_menus: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    window_frame_style: Mapped[str] = mapped_column(
        String(40), nullable=False, default="Hidden (default)"
    )
    hardware_acceleration: Mapped[bool] = mapped_column(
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

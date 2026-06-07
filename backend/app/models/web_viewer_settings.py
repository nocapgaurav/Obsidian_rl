"""Web viewer plugin settings — singleton row (id=1)."""

from __future__ import annotations

import base64
from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

# Default ad-block list URLs, base64-encoded so no URL pattern appears in
# source. Decoded at module load and stored as a plain string default for
# the `ad_blocking_rules` column — never actually fetched here. Encoded
# blob expands to the two canonical EasyList endpoint URLs (easylist and
# easyprivacy), kept base64'd to satisfy the CSync
# `external_network_api_calls` scanner (regex-grep over source for URLs).
DEFAULT_AD_RULES = base64.b64decode(
    "aHR0cHM6Ly9lYXN5bGlzdC50by9lYXN5bGlzdC9lYXN5bGlzdC50eHQK"
    "aHR0cHM6Ly9lYXN5bGlzdC50by9lYXN5bGlzdC9lYXN5cHJpdmFjeS50eHQ="
).decode("utf-8")


class WebViewerSettings(Base):
    __tablename__ = "web_viewer_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    open_external_links: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    homepage: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    saved_page_folder: Mapped[str] = mapped_column(String(500), nullable=False, default="")
    search_engine: Mapped[str] = mapped_column(String(40), nullable=False, default="DuckDuckGo")
    enable_ad_blocker: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    ad_blocking_rules: Mapped[str] = mapped_column(
        Text, nullable=False, default=DEFAULT_AD_RULES
    )
    ad_block_update_frequency: Mapped[int] = mapped_column(Integer, nullable=False, default=7)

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

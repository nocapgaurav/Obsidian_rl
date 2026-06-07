"""Files-and-Links settings model — singleton row (id=1) for the Files and links tab."""

from __future__ import annotations

from datetime import datetime

from sqlalchemy import Boolean, DateTime, Integer, String, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class FilesLinksSettings(Base):
    """Singleton row holding the user's Files-and-links-tab preferences."""

    __tablename__ = "files_links_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Top section
    default_file_to_open: Mapped[str] = mapped_column(
        String(40), nullable=False, default="Last opened"
    )
    default_location_new_notes: Mapped[str] = mapped_column(
        String(80), nullable=False, default="Vault folder"
    )
    # Vault-relative folder path used ONLY when
    # `default_location_new_notes == "In the folder specified below"`.
    # Empty string for the other modes — the create endpoint ignores this
    # field unless the parent mode is the explicit-folder one. Capped at
    # 500 chars to fit comfortably below the typical filesystem path
    # limit (260 Windows / 1024 POSIX) with headroom for the filename.
    new_notes_folder: Mapped[str] = mapped_column(
        String(500), nullable=False, default=""
    )
    default_location_new_attachments: Mapped[str] = mapped_column(
        String(80), nullable=False, default="Vault folder"
    )
    # Same shape as `new_notes_folder` but for the attachments mode. Two
    # separate columns so the user can pick different folders for notes
    # vs attachments (matching real Obsidian).
    new_attachments_folder: Mapped[str] = mapped_column(
        String(500), nullable=False, default=""
    )

    # Links
    new_link_format: Mapped[str] = mapped_column(
        String(40), nullable=False, default="Shortest path when possible"
    )
    auto_update_internal_links: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )
    use_wikilinks: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    show_all_file_types: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Trash
    confirm_before_delete: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    delete_attachments_behavior: Mapped[str] = mapped_column(
        String(20), nullable=False, default="Ask each time"
    )
    deleted_files_action: Mapped[str] = mapped_column(
        String(40), nullable=False, default="Move to system trash"
    )

    # Advanced
    override_config_folder: Mapped[str] = mapped_column(
        String(200), nullable=False, default=".obsidian"
    )
    allow_uri_callbacks: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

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

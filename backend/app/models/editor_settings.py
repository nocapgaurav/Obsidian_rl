"""Editor settings model — singleton row (id=1) backing the Editor tab of the Settings modal."""

from __future__ import annotations

import json
from datetime import datetime
from typing import Any

from sqlalchemy import Boolean, DateTime, Integer, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class EditorSettings(Base):
    """Singleton row holding the user's Editor-tab preferences.

    Most fields are simple scalars. `spellcheck_languages` is a JSON-encoded
    list of strings (SQLite has no native array type, and a Text column keeps
    the schema portable).
    """

    __tablename__ = "editor_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)

    # Top section (tab/view defaults)
    always_focus_new_tabs: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    default_view_new_tabs: Mapped[str] = mapped_column(
        String(40), nullable=False, default="Editing view"
    )
    default_editing_mode: Mapped[str] = mapped_column(
        String(40), nullable=False, default="Live Preview"
    )
    show_editing_mode_status_bar: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True
    )

    # Display
    readable_line_length: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    strict_line_breaks: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    properties_in_document: Mapped[str] = mapped_column(
        String(20), nullable=False, default="Visible"
    )
    fold_heading: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    fold_indent: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    line_numbers: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    indentation_guides: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    rtl: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    # Behavior
    spellcheck: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    spellcheck_languages_json: Mapped[str] = mapped_column(
        Text,
        nullable=False,
        default='["English (United States)"]',
    )
    auto_pair_brackets: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    auto_pair_markdown_syntax: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    smart_lists: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    indent_using_tabs: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    indent_visual_width: Mapped[int] = mapped_column(Integer, nullable=False, default=4)

    # Advanced
    convert_pasted_html: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    vim_key_bindings: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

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

    def spellcheck_languages_list(self) -> list[str]:
        try:
            value: Any = json.loads(self.spellcheck_languages_json)
        except json.JSONDecodeError:
            return []
        return [str(v) for v in value] if isinstance(value, list) else []

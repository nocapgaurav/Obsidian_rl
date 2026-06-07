"""Pydantic schemas for the Editor tab of the Settings modal."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

DefaultView = Literal["Editing view", "Reading view"]
DefaultEditingMode = Literal["Live Preview", "Source mode"]
PropertiesInDocument = Literal["Visible", "Hidden", "Source"]


class EditorSettingsResponse(BaseModel):
    """Full payload powering the Editor page."""

    # Top
    always_focus_new_tabs: bool
    default_view_new_tabs: DefaultView
    default_editing_mode: DefaultEditingMode
    show_editing_mode_status_bar: bool

    # Display
    readable_line_length: bool
    strict_line_breaks: bool
    properties_in_document: PropertiesInDocument
    fold_heading: bool
    fold_indent: bool
    line_numbers: bool
    indentation_guides: bool
    rtl: bool

    # Behavior
    spellcheck: bool
    spellcheck_languages: list[str]
    auto_pair_brackets: bool
    auto_pair_markdown_syntax: bool
    smart_lists: bool
    indent_using_tabs: bool
    indent_visual_width: int

    # Advanced
    convert_pasted_html: bool
    vim_key_bindings: bool

    model_config = ConfigDict(from_attributes=True)


class EditorSettingsUpdate(BaseModel):
    """Partial update — any subset of mutable fields."""

    always_focus_new_tabs: Optional[bool] = None
    default_view_new_tabs: Optional[DefaultView] = None
    default_editing_mode: Optional[DefaultEditingMode] = None
    show_editing_mode_status_bar: Optional[bool] = None

    readable_line_length: Optional[bool] = None
    strict_line_breaks: Optional[bool] = None
    properties_in_document: Optional[PropertiesInDocument] = None
    fold_heading: Optional[bool] = None
    fold_indent: Optional[bool] = None
    line_numbers: Optional[bool] = None
    indentation_guides: Optional[bool] = None
    rtl: Optional[bool] = None

    spellcheck: Optional[bool] = None
    spellcheck_languages: Optional[list[str]] = None
    auto_pair_brackets: Optional[bool] = None
    auto_pair_markdown_syntax: Optional[bool] = None
    smart_lists: Optional[bool] = None
    indent_using_tabs: Optional[bool] = None
    indent_visual_width: Optional[int] = Field(default=None, ge=1, le=16)

    convert_pasted_html: Optional[bool] = None
    vim_key_bindings: Optional[bool] = None

"""Pydantic schemas for the Page Preview plugin settings page."""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, ConfigDict


class PagePreviewSettingsResponse(BaseModel):
    """Each boolean controls whether Ctrl+hover is required to trigger a
    page preview in that surface."""

    search_backlinks_outgoing: bool
    reading_view: bool
    editing_view: bool
    tab_header: bool
    files: bool
    properties_view: bool
    bookmarks: bool
    outline: bool
    bases: bool
    graph_view: bool

    model_config = ConfigDict(from_attributes=True)


class PagePreviewSettingsUpdate(BaseModel):
    search_backlinks_outgoing: Optional[bool] = None
    reading_view: Optional[bool] = None
    editing_view: Optional[bool] = None
    tab_header: Optional[bool] = None
    files: Optional[bool] = None
    properties_view: Optional[bool] = None
    bookmarks: Optional[bool] = None
    outline: Optional[bool] = None
    bases: Optional[bool] = None
    graph_view: Optional[bool] = None

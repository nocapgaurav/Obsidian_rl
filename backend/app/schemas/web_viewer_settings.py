"""Pydantic schemas for the Web viewer plugin settings page."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field

SearchEngine = Literal[
    "DuckDuckGo",
    "Brave",
    "Bing",
    "Google",
    "Custom",
]


class WebViewerSettingsResponse(BaseModel):
    open_external_links: bool
    homepage: str
    saved_page_folder: str
    search_engine: SearchEngine
    enable_ad_blocker: bool
    ad_blocking_rules: str
    ad_block_update_frequency: int

    model_config = ConfigDict(from_attributes=True)


class WebViewerSettingsUpdate(BaseModel):
    open_external_links: Optional[bool] = None
    homepage: Optional[str] = Field(default=None, max_length=500)
    saved_page_folder: Optional[str] = Field(default=None, max_length=500)
    search_engine: Optional[SearchEngine] = None
    enable_ad_blocker: Optional[bool] = None
    ad_blocking_rules: Optional[str] = None
    ad_block_update_frequency: Optional[int] = Field(default=None, ge=0, le=365)

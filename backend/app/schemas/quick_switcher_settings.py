"""Pydantic schemas for the Quick switcher tab of the Settings modal."""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, ConfigDict


class QuickSwitcherSettingsResponse(BaseModel):
    """Full payload powering the Quick switcher page."""

    show_existing_only: bool
    show_attachments: bool

    model_config = ConfigDict(from_attributes=True)


class QuickSwitcherSettingsUpdate(BaseModel):
    """Partial update — any subset of mutable fields."""

    show_existing_only: Optional[bool] = None
    show_attachments: Optional[bool] = None

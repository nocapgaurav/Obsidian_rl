"""Pydantic schemas for the Backlinks plugin Settings tab."""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class BacklinksSettingsResponse(BaseModel):
    """Full payload powering the Backlinks settings page."""

    show_at_bottom_of_notes: bool

    model_config = ConfigDict(from_attributes=True)


class BacklinksSettingsUpdate(BaseModel):
    """Partial update — currently only the one toggle, kept as a model so
    adding fields later doesn't require touching every caller."""

    show_at_bottom_of_notes: Optional[bool] = Field(default=None)

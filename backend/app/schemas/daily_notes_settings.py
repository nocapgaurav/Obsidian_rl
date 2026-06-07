"""Pydantic schemas for the Daily notes tab of the Settings modal."""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class DailyNotesSettingsResponse(BaseModel):
    """Full payload powering the Daily notes page."""

    date_format: str
    new_file_location: str
    template_file_location: str

    model_config = ConfigDict(from_attributes=True)


class DailyNotesSettingsUpdate(BaseModel):
    """Partial update — any subset of mutable fields."""

    date_format: Optional[str] = Field(default=None, min_length=1, max_length=80)
    new_file_location: Optional[str] = Field(default=None, max_length=255)
    template_file_location: Optional[str] = Field(default=None, max_length=255)

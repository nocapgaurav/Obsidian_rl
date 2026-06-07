"""Pydantic schemas for the Templates tab of the Settings modal."""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, ConfigDict, Field


class TemplatesSettingsResponse(BaseModel):
    """Full payload powering the Templates page."""

    folder: str
    date_format: str
    time_format: str

    model_config = ConfigDict(from_attributes=True)


class TemplatesSettingsUpdate(BaseModel):
    """Partial update — any subset of mutable fields."""

    folder: Optional[str] = Field(default=None, max_length=255)
    date_format: Optional[str] = Field(default=None, min_length=1, max_length=80)
    time_format: Optional[str] = Field(default=None, min_length=1, max_length=80)

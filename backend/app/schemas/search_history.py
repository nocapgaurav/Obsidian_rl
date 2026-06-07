"""Pydantic schemas for /api/search/history."""

from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, ConfigDict, Field


class SearchHistoryEntryResponse(BaseModel):
    """One row in the user's saved search history."""

    id: int
    query: str
    created_at: datetime

    model_config = ConfigDict(from_attributes=True)


class SearchHistoryCreate(BaseModel):
    """Body for `POST /api/search/history`."""

    query: str = Field(min_length=1, max_length=2000)

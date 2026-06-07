"""Pydantic schemas for /api/settings/search-preferences."""

from __future__ import annotations

from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict

SearchSortKey = Literal[
    "name-asc",
    "name-desc",
    "updated-desc",
    "updated-asc",
    "created-desc",
    "created-asc",
]


class SearchPreferencesResponse(BaseModel):
    """Full payload powering the Search panel's UI preferences."""

    sort_order: SearchSortKey
    collapse_results: bool
    show_more_context: bool
    explain_search_terms: bool

    model_config = ConfigDict(from_attributes=True)


class SearchPreferencesUpdate(BaseModel):
    """Partial update — any subset of mutable fields."""

    sort_order: Optional[SearchSortKey] = None
    collapse_results: Optional[bool] = None
    show_more_context: Optional[bool] = None
    explain_search_terms: Optional[bool] = None

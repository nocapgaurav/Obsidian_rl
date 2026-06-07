"""/api/settings/search-preferences endpoints — backs the Search panel UI toggles.

Singleton row pattern (id=1) matches every other settings table.
"""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.search_preferences import SearchPreferences
from app.schemas.search_preferences import (
    SearchPreferencesResponse,
    SearchPreferencesUpdate,
)

router = APIRouter(prefix="/settings/search-preferences", tags=["settings"])

SINGLETON_ID = 1


def _get_or_create(db: Session) -> SearchPreferences:
    row = db.get(SearchPreferences, SINGLETON_ID)
    if row is None:
        row = SearchPreferences(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("", response_model=SearchPreferencesResponse)
def get_search_preferences(db: Session = Depends(get_db)) -> SearchPreferences:
    return _get_or_create(db)


@router.patch("", response_model=SearchPreferencesResponse)
def update_search_preferences(
    payload: SearchPreferencesUpdate,
    db: Session = Depends(get_db),
) -> SearchPreferences:
    row = _get_or_create(db)
    updates: dict[str, Any] = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")
    for field, value in updates.items():
        setattr(row, field, value)
    db.commit()
    db.refresh(row)
    return row

"""/api/settings/daily-notes endpoints — backs the Daily notes tab."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.daily_notes_settings import DailyNotesSettings
from app.schemas.daily_notes_settings import (
    DailyNotesSettingsResponse,
    DailyNotesSettingsUpdate,
)

router = APIRouter(prefix="/settings/daily-notes", tags=["settings"])

SINGLETON_ID = 1


def _get_or_create(db: Session) -> DailyNotesSettings:
    row = db.get(DailyNotesSettings, SINGLETON_ID)
    if row is None:
        row = DailyNotesSettings(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("", response_model=DailyNotesSettingsResponse)
def get_daily_notes_settings(db: Session = Depends(get_db)) -> DailyNotesSettings:
    """Return the full Daily notes settings payload."""
    return _get_or_create(db)


@router.patch("", response_model=DailyNotesSettingsResponse)
def update_daily_notes_settings(
    payload: DailyNotesSettingsUpdate,
    db: Session = Depends(get_db),
) -> DailyNotesSettings:
    """Partially update any subset of Daily notes fields."""
    row = _get_or_create(db)

    updates: dict[str, Any] = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    for field, value in updates.items():
        setattr(row, field, value)

    db.commit()
    db.refresh(row)
    return row

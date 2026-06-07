"""/api/settings/appearance endpoints — backs the Appearance tab."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.appearance_settings import AppearanceSettings
from app.schemas.appearance_settings import (
    AppearanceSettingsResponse,
    AppearanceSettingsUpdate,
)

router = APIRouter(prefix="/settings/appearance", tags=["settings"])

SINGLETON_ID = 1


def _get_or_create(db: Session) -> AppearanceSettings:
    row = db.get(AppearanceSettings, SINGLETON_ID)
    if row is None:
        row = AppearanceSettings(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("", response_model=AppearanceSettingsResponse)
def get_appearance_settings(db: Session = Depends(get_db)) -> AppearanceSettings:
    """Return the full Appearance settings payload."""
    return _get_or_create(db)


@router.patch("", response_model=AppearanceSettingsResponse)
def update_appearance_settings(
    payload: AppearanceSettingsUpdate,
    db: Session = Depends(get_db),
) -> AppearanceSettings:
    """Partially update any subset of Appearance fields."""
    row = _get_or_create(db)

    updates: dict[str, Any] = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    for field, value in updates.items():
        setattr(row, field, value)

    db.commit()
    db.refresh(row)
    return row

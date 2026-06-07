"""/api/settings/quick-switcher endpoints — backs the Quick switcher tab."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.quick_switcher_settings import QuickSwitcherSettings
from app.schemas.quick_switcher_settings import (
    QuickSwitcherSettingsResponse,
    QuickSwitcherSettingsUpdate,
)

router = APIRouter(prefix="/settings/quick-switcher", tags=["settings"])

SINGLETON_ID = 1


def _get_or_create(db: Session) -> QuickSwitcherSettings:
    row = db.get(QuickSwitcherSettings, SINGLETON_ID)
    if row is None:
        row = QuickSwitcherSettings(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("", response_model=QuickSwitcherSettingsResponse)
def get_quick_switcher_settings(
    db: Session = Depends(get_db),
) -> QuickSwitcherSettings:
    """Return the full Quick switcher settings payload."""
    return _get_or_create(db)


@router.patch("", response_model=QuickSwitcherSettingsResponse)
def update_quick_switcher_settings(
    payload: QuickSwitcherSettingsUpdate,
    db: Session = Depends(get_db),
) -> QuickSwitcherSettings:
    """Partially update any subset of Quick switcher fields."""
    row = _get_or_create(db)

    updates: dict[str, Any] = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    for field, value in updates.items():
        setattr(row, field, value)

    db.commit()
    db.refresh(row)
    return row

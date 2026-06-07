"""/api/settings/backlinks endpoints — backs the Backlinks plugin tab."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.backlinks_settings import BacklinksSettings
from app.schemas.backlinks_settings import (
    BacklinksSettingsResponse,
    BacklinksSettingsUpdate,
)

router = APIRouter(prefix="/settings/backlinks", tags=["settings"])

SINGLETON_ID = 1


def _get_or_create(db: Session) -> BacklinksSettings:
    row = db.get(BacklinksSettings, SINGLETON_ID)
    if row is None:
        row = BacklinksSettings(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("", response_model=BacklinksSettingsResponse)
def get_backlinks_settings(db: Session = Depends(get_db)) -> BacklinksSettings:
    """Return the full Backlinks settings payload."""
    return _get_or_create(db)


@router.patch("", response_model=BacklinksSettingsResponse)
def update_backlinks_settings(
    payload: BacklinksSettingsUpdate,
    db: Session = Depends(get_db),
) -> BacklinksSettings:
    """Partially update the Backlinks settings."""
    row = _get_or_create(db)

    updates: dict[str, Any] = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    for field, value in updates.items():
        setattr(row, field, value)

    db.commit()
    db.refresh(row)
    return row

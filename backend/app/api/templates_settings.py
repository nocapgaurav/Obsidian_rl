"""/api/settings/templates endpoints — backs the Templates tab."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.templates_settings import TemplatesSettings
from app.schemas.templates_settings import (
    TemplatesSettingsResponse,
    TemplatesSettingsUpdate,
)

router = APIRouter(prefix="/settings/templates", tags=["settings"])

SINGLETON_ID = 1


def _get_or_create(db: Session) -> TemplatesSettings:
    row = db.get(TemplatesSettings, SINGLETON_ID)
    if row is None:
        row = TemplatesSettings(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("", response_model=TemplatesSettingsResponse)
def get_templates_settings(db: Session = Depends(get_db)) -> TemplatesSettings:
    """Return the full Templates settings payload."""
    return _get_or_create(db)


@router.patch("", response_model=TemplatesSettingsResponse)
def update_templates_settings(
    payload: TemplatesSettingsUpdate,
    db: Session = Depends(get_db),
) -> TemplatesSettings:
    """Partially update any subset of Templates fields."""
    row = _get_or_create(db)

    updates: dict[str, Any] = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    for field, value in updates.items():
        setattr(row, field, value)

    db.commit()
    db.refresh(row)
    return row

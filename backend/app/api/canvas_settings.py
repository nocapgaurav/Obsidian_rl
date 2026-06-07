"""/api/settings/canvas endpoints — backs the Canvas view's UI toggles."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.canvas_settings import CanvasSettings
from app.schemas.canvas_settings import (
    CanvasSettingsResponse,
    CanvasSettingsUpdate,
)

router = APIRouter(prefix="/settings/canvas", tags=["settings"])

SINGLETON_ID = 1


def _get_or_create(db: Session) -> CanvasSettings:
    row = db.get(CanvasSettings, SINGLETON_ID)
    if row is None:
        row = CanvasSettings(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("", response_model=CanvasSettingsResponse)
def get_canvas_settings(db: Session = Depends(get_db)) -> CanvasSettings:
    return _get_or_create(db)


@router.patch("", response_model=CanvasSettingsResponse)
def update_canvas_settings(
    payload: CanvasSettingsUpdate,
    db: Session = Depends(get_db),
) -> CanvasSettings:
    row = _get_or_create(db)
    updates: dict[str, Any] = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")
    for field, value in updates.items():
        setattr(row, field, value)
    db.commit()
    db.refresh(row)
    return row

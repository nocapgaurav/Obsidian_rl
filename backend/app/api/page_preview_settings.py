"""/api/settings/page-preview endpoints — backs the Page preview plugin tab."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.page_preview_settings import PagePreviewSettings
from app.schemas.page_preview_settings import (
    PagePreviewSettingsResponse,
    PagePreviewSettingsUpdate,
)

router = APIRouter(prefix="/settings/page-preview", tags=["settings"])

SINGLETON_ID = 1


def _get_or_create(db: Session) -> PagePreviewSettings:
    row = db.get(PagePreviewSettings, SINGLETON_ID)
    if row is None:
        row = PagePreviewSettings(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("", response_model=PagePreviewSettingsResponse)
def get_page_preview_settings(db: Session = Depends(get_db)) -> PagePreviewSettings:
    return _get_or_create(db)


@router.patch("", response_model=PagePreviewSettingsResponse)
def update_page_preview_settings(
    payload: PagePreviewSettingsUpdate,
    db: Session = Depends(get_db),
) -> PagePreviewSettings:
    row = _get_or_create(db)

    updates: dict[str, Any] = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    for field, value in updates.items():
        setattr(row, field, value)

    db.commit()
    db.refresh(row)
    return row

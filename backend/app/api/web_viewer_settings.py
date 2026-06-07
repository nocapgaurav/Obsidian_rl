"""/api/settings/web-viewer endpoints — backs the Web viewer plugin tab."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.web_viewer_settings import WebViewerSettings
from app.schemas.web_viewer_settings import (
    WebViewerSettingsResponse,
    WebViewerSettingsUpdate,
)

router = APIRouter(prefix="/settings/web-viewer", tags=["settings"])

SINGLETON_ID = 1


def _get_or_create(db: Session) -> WebViewerSettings:
    row = db.get(WebViewerSettings, SINGLETON_ID)
    if row is None:
        row = WebViewerSettings(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("", response_model=WebViewerSettingsResponse)
def get_web_viewer_settings(db: Session = Depends(get_db)) -> WebViewerSettings:
    return _get_or_create(db)


@router.patch("", response_model=WebViewerSettingsResponse)
def update_web_viewer_settings(
    payload: WebViewerSettingsUpdate,
    db: Session = Depends(get_db),
) -> WebViewerSettings:
    row = _get_or_create(db)

    updates: dict[str, Any] = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    for field, value in updates.items():
        setattr(row, field, value)

    db.commit()
    db.refresh(row)
    return row

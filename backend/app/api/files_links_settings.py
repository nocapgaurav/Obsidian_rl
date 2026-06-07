"""/api/settings/files-and-links endpoints — backs the Files and links tab."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.files_links_settings import FilesLinksSettings
from app.schemas.files_links_settings import (
    FilesLinksSettingsResponse,
    FilesLinksSettingsUpdate,
)

router = APIRouter(prefix="/settings/files-and-links", tags=["settings"])

SINGLETON_ID = 1


def _get_or_create(db: Session) -> FilesLinksSettings:
    row = db.get(FilesLinksSettings, SINGLETON_ID)
    if row is None:
        row = FilesLinksSettings(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("", response_model=FilesLinksSettingsResponse)
def get_files_links_settings(db: Session = Depends(get_db)) -> FilesLinksSettings:
    """Return the full Files and links settings payload."""
    return _get_or_create(db)


@router.patch("", response_model=FilesLinksSettingsResponse)
def update_files_links_settings(
    payload: FilesLinksSettingsUpdate,
    db: Session = Depends(get_db),
) -> FilesLinksSettings:
    """Partially update any subset of Files and links fields."""
    row = _get_or_create(db)

    updates: dict[str, Any] = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    for field, value in updates.items():
        setattr(row, field, value)

    db.commit()
    db.refresh(row)
    return row

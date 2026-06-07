"""/api/settings endpoints — backs the Settings modal UI."""

from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.config import APP_CONFIG_PATH
from app.models.user_settings import UserSettings
from app.schemas.settings import (
    AccountInfo,
    AppInfo,
    LicenseInfo,
    SettingsGeneralResponse,
    SettingsGeneralUpdate,
)

router = APIRouter(prefix="/settings", tags=["settings"])

SINGLETON_ID = 1


def _load_app_version() -> str:
    """Read current_version from app.config; fall back to a sensible default."""
    try:
        data = json.loads(APP_CONFIG_PATH.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return "1.12.7"
    return str(data.get("current_version") or "1.12.7")


def _get_or_create(db: Session) -> UserSettings:
    """Return the singleton settings row, creating it on first access."""
    row = db.get(UserSettings, SINGLETON_ID)
    if row is None:
        row = UserSettings(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _to_response(row: UserSettings) -> SettingsGeneralResponse:
    version = _load_app_version()
    return SettingsGeneralResponse(
        app=AppInfo(version=version, installer_version=version),
        auto_updates_enabled=row.auto_updates_enabled,
        language=row.language,
        account=AccountInfo(name=row.name, email=row.email),
        license=LicenseInfo(
            has_catalyst=row.has_catalyst_license,
            has_commercial=row.has_commercial_license,
        ),
        skip_delete_confirm=row.skip_delete_confirm,
    )


@router.get("/general", response_model=SettingsGeneralResponse)
def get_general_settings(db: Session = Depends(get_db)) -> SettingsGeneralResponse:
    """Return the data shown on the General page of the Settings modal."""
    row = _get_or_create(db)
    return _to_response(row)


@router.patch("/general", response_model=SettingsGeneralResponse)
def update_general_settings(
    payload: SettingsGeneralUpdate,
    db: Session = Depends(get_db),
) -> SettingsGeneralResponse:
    """Partially update the mutable fields on the General page."""
    row = _get_or_create(db)

    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    for field, value in updates.items():
        setattr(row, field, value)

    db.commit()
    db.refresh(row)
    return _to_response(row)
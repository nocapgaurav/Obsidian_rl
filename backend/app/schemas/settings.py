"""Pydantic schemas for the Settings modal endpoints."""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field


class AppInfo(BaseModel):
    version: str
    installer_version: str


class AccountInfo(BaseModel):
    name: str
    email: str


class LicenseInfo(BaseModel):
    has_catalyst: bool
    has_commercial: bool


class SettingsGeneralResponse(BaseModel):
    """Full payload powering the General page of the Settings modal."""

    app: AppInfo
    auto_updates_enabled: bool
    language: str
    account: AccountInfo
    license: LicenseInfo
    # "Don't ask again" preference for the delete-file confirmation dialog.
    # Previously persisted as `localStorage["obs:skipDeleteConfirm"]`.
    skip_delete_confirm: bool

    model_config = ConfigDict(from_attributes=True)


class SettingsGeneralUpdate(BaseModel):
    """Partial update for mutable General-page fields."""

    auto_updates_enabled: Optional[bool] = Field(default=None)
    language: Optional[str] = Field(default=None, min_length=1, max_length=50)
    name: Optional[str] = Field(default=None, min_length=1, max_length=255)
    email: Optional[str] = Field(default=None, min_length=1, max_length=255)
    skip_delete_confirm: Optional[bool] = Field(default=None)
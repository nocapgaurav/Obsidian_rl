"""Pydantic schemas for /api/settings/canvas."""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, ConfigDict


class CanvasSettingsResponse(BaseModel):
    """Full payload powering the Canvas view's UI toggles."""

    snap_to_grid: bool
    snap_to_objects: bool
    read_only: bool

    model_config = ConfigDict(from_attributes=True)


class CanvasSettingsUpdate(BaseModel):
    """Partial update — any subset of mutable fields."""

    snap_to_grid: Optional[bool] = None
    snap_to_objects: Optional[bool] = None
    read_only: Optional[bool] = None

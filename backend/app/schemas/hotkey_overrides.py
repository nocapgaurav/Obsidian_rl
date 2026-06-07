"""Pydantic schemas for /api/settings/hotkeys."""

from __future__ import annotations

from typing import Optional

from pydantic import BaseModel, Field


class KeyBinding(BaseModel):
    """One key combination. Mirrors the frontend's `KeyBinding` shape."""

    key: str = Field(min_length=1, max_length=40)
    ctrl: bool = False
    shift: bool = False
    alt: bool = False
    meta: bool = False


class HotkeyOverrideUpdate(BaseModel):
    """Body for `PATCH /api/settings/hotkeys/{command_id}`.

    `bindings: null` means "explicitly clear this command's default" (the
    command becomes unbound). An empty list `[]` is treated the same way.
    `bindings: [...]` replaces the override list wholesale.
    """

    bindings: Optional[list[KeyBinding]] = None


class HotkeyOverridesResponse(BaseModel):
    """Response from `GET /api/settings/hotkeys` — the full override map.

    Shape: `{ command_id: bindings | null }`. A `null` value means the user
    has cleared the default binding for that command. Absent keys mean the
    frontend defaults stand.
    """

    overrides: dict[str, Optional[list[KeyBinding]]]

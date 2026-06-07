"""/api/settings/hotkeys endpoints.

Stores per-command binding overrides that diverge from the frontend's
`PRIORITY_HOTKEYS` defaults. Each row in `hotkey_overrides` represents one
command:

  - `bindings_json = "[...]"` → the user has set a custom binding list
  - `bindings_json = NULL`    → the user has explicitly cleared the default
  - row absent                → frontend default stands

This mirrors the diff-shape the previous `localStorage["obs:hotkeys"]`
store used, so a one-shot migration on the frontend is simple.
"""

from __future__ import annotations

import json
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.hotkey_override import HotkeyOverride
from app.schemas.hotkey_overrides import (
    HotkeyOverridesResponse,
    HotkeyOverrideUpdate,
    KeyBinding,
)

router = APIRouter(prefix="/settings/hotkeys", tags=["settings"])


def _serialise(bindings: Optional[list[KeyBinding]]) -> Optional[str]:
    if bindings is None:
        return None
    return json.dumps([b.model_dump() for b in bindings])


def _deserialise(raw: Optional[str]) -> Optional[list[KeyBinding]]:
    if raw is None:
        return None
    try:
        parsed = json.loads(raw)
    except json.JSONDecodeError:
        return None
    if not isinstance(parsed, list):
        return None
    out: list[KeyBinding] = []
    for entry in parsed:
        try:
            out.append(KeyBinding.model_validate(entry))
        except Exception:
            # Skip malformed entries; never raise — defaults will fill in.
            continue
    return out


@router.get("", response_model=HotkeyOverridesResponse)
def list_hotkey_overrides(db: Session = Depends(get_db)) -> HotkeyOverridesResponse:
    """Return every per-command override the user has set."""
    rows = db.execute(select(HotkeyOverride)).scalars().all()
    overrides: dict[str, Optional[list[KeyBinding]]] = {}
    for row in rows:
        overrides[row.command_id] = _deserialise(row.bindings_json)
    return HotkeyOverridesResponse(overrides=overrides)


@router.patch("/{command_id}", response_model=HotkeyOverridesResponse)
def upsert_hotkey_override(
    command_id: str,
    payload: HotkeyOverrideUpdate,
    db: Session = Depends(get_db),
) -> HotkeyOverridesResponse:
    """Upsert a single command's binding override.

    `bindings: null` and `bindings: []` both store NULL in `bindings_json`,
    meaning "the user has cleared the default for this command".
    """
    if not command_id.strip():
        raise HTTPException(status_code=422, detail="command_id must not be empty")

    normalised: Optional[list[KeyBinding]]
    if payload.bindings is None or len(payload.bindings) == 0:
        normalised = None
    else:
        normalised = payload.bindings

    row = db.get(HotkeyOverride, command_id)
    serialised = _serialise(normalised)
    if row is None:
        row = HotkeyOverride(command_id=command_id, bindings_json=serialised)
        db.add(row)
    else:
        row.bindings_json = serialised
    db.commit()
    return list_hotkey_overrides(db)


@router.delete("/{command_id}", response_model=HotkeyOverridesResponse)
def remove_hotkey_override(
    command_id: str,
    db: Session = Depends(get_db),
) -> HotkeyOverridesResponse:
    """Remove a single command's override row entirely.

    After this call the frontend default binding stands for that command.
    Idempotent: deleting a row that doesn't exist is a no-op.
    """
    db.execute(delete(HotkeyOverride).where(HotkeyOverride.command_id == command_id))
    db.commit()
    return list_hotkey_overrides(db)

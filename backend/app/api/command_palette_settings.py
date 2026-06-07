"""/api/settings/command-palette endpoints — backs the Command palette tab."""

from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.command_palette_settings import CommandPaletteSettings
from app.schemas.command_palette_settings import (
    CommandPaletteSettingsResponse,
    CommandPaletteSettingsUpdate,
)

router = APIRouter(prefix="/settings/command-palette", tags=["settings"])

SINGLETON_ID = 1


def _get_or_create(db: Session) -> CommandPaletteSettings:
    row = db.get(CommandPaletteSettings, SINGLETON_ID)
    if row is None:
        row = CommandPaletteSettings(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _to_response(row: CommandPaletteSettings) -> CommandPaletteSettingsResponse:
    # `pinned_command_ids` is stored as a JSON-encoded text blob; decode here
    # so the API surface stays a clean `list[str]`. Malformed JSON degrades
    # to an empty list rather than crashing — same approach the hotkey
    # overrides route takes for its bindings_json.
    try:
        parsed = json.loads(row.pinned_command_ids)
        ids = [str(x) for x in parsed] if isinstance(parsed, list) else []
    except (json.JSONDecodeError, TypeError):
        ids = []
    return CommandPaletteSettingsResponse(pinned_command_ids=ids)


@router.get("", response_model=CommandPaletteSettingsResponse)
def get_command_palette_settings(
    db: Session = Depends(get_db),
) -> CommandPaletteSettingsResponse:
    """Return the user's pinned command palette commands, in order."""
    return _to_response(_get_or_create(db))


@router.patch("", response_model=CommandPaletteSettingsResponse)
def update_command_palette_settings(
    payload: CommandPaletteSettingsUpdate,
    db: Session = Depends(get_db),
) -> CommandPaletteSettingsResponse:
    """Replace the pinned list. Add / remove / reorder all flow through here
    — the client sends the new ordered list and we overwrite."""
    row = _get_or_create(db)

    if payload.pinned_command_ids is None:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    # Validate as we go: every entry must be a non-empty string; duplicates
    # are silently de-duped so a buggy client can't poison the order.
    seen: set[str] = set()
    cleaned: list[str] = []
    for raw in payload.pinned_command_ids:
        if not isinstance(raw, str):
            continue
        s = raw.strip()
        if not s or s in seen:
            continue
        seen.add(s)
        cleaned.append(s)

    row.pinned_command_ids = json.dumps(cleaned)
    db.commit()
    db.refresh(row)
    return _to_response(row)

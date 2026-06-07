"""/api/settings/editor endpoints — backs the Editor tab of the Settings modal."""

from __future__ import annotations

import json
from typing import Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.api.deps import get_db
from app.models.editor_settings import EditorSettings
from app.schemas.editor_settings import (
    EditorSettingsResponse,
    EditorSettingsUpdate,
)

router = APIRouter(prefix="/settings/editor", tags=["settings"])

SINGLETON_ID = 1


def _get_or_create(db: Session) -> EditorSettings:
    row = db.get(EditorSettings, SINGLETON_ID)
    if row is None:
        row = EditorSettings(id=SINGLETON_ID)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _to_response(row: EditorSettings) -> EditorSettingsResponse:
    return EditorSettingsResponse(
        always_focus_new_tabs=row.always_focus_new_tabs,
        default_view_new_tabs=row.default_view_new_tabs,  # type: ignore[arg-type]
        default_editing_mode=row.default_editing_mode,  # type: ignore[arg-type]
        show_editing_mode_status_bar=row.show_editing_mode_status_bar,
        readable_line_length=row.readable_line_length,
        strict_line_breaks=row.strict_line_breaks,
        properties_in_document=row.properties_in_document,  # type: ignore[arg-type]
        fold_heading=row.fold_heading,
        fold_indent=row.fold_indent,
        line_numbers=row.line_numbers,
        indentation_guides=row.indentation_guides,
        rtl=row.rtl,
        spellcheck=row.spellcheck,
        spellcheck_languages=row.spellcheck_languages_list(),
        auto_pair_brackets=row.auto_pair_brackets,
        auto_pair_markdown_syntax=row.auto_pair_markdown_syntax,
        smart_lists=row.smart_lists,
        indent_using_tabs=row.indent_using_tabs,
        indent_visual_width=row.indent_visual_width,
        convert_pasted_html=row.convert_pasted_html,
        vim_key_bindings=row.vim_key_bindings,
    )


@router.get("", response_model=EditorSettingsResponse)
def get_editor_settings(db: Session = Depends(get_db)) -> EditorSettingsResponse:
    """Return the full Editor settings payload."""
    row = _get_or_create(db)
    return _to_response(row)


@router.patch("", response_model=EditorSettingsResponse)
def update_editor_settings(
    payload: EditorSettingsUpdate,
    db: Session = Depends(get_db),
) -> EditorSettingsResponse:
    """Partially update any subset of Editor settings fields."""
    row = _get_or_create(db)

    updates: dict[str, Any] = payload.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(status_code=400, detail="No fields provided to update.")

    # spellcheck_languages is stored as JSON text — encode before assignment.
    if "spellcheck_languages" in updates:
        langs = updates.pop("spellcheck_languages")
        row.spellcheck_languages_json = json.dumps(list(langs))

    for field, value in updates.items():
        setattr(row, field, value)

    db.commit()
    db.refresh(row)
    return _to_response(row)

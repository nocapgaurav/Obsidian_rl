from __future__ import annotations

import json
import re
from typing import Any, Dict

import yaml

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_NOTE_NAME = "Onboarding Master Checklist"
TARGET_FOLDER = "References"
TARGET_GROUP_NAME = "HR Quick Links"
TARGET_TEMPLATE_PATH = "Templates/Daily Note Template"
TARGET_PROPERTY_NAME = "tags"
TARGET_BASE_NAME = "Meetings"
TARGET_VIEW_NAME = "Meetings"
TARGET_LIMIT = 10
TARGET_COMMAND_ID = "editor:toggle-bold"


def _unwrap_state(current_state: Dict[str, Any]) -> Dict[str, Any]:
    """Handle both wrapped {"state": {...}} and flat state dicts."""
    if not isinstance(current_state, dict):
        return {}
    state = current_state.get("state")
    if isinstance(state, dict):
        return state
    return current_state


def _rows(state: Dict[str, Any], table: str) -> list:
    """Get rows from a state table, returning empty list if missing."""
    return state.get(table) or []


def _normalize_text(value: Any) -> str:
    """Normalize text for case-insensitive, whitespace-tolerant comparison."""
    text = str(value or "").strip()
    text = re.sub(r"<[^>]+>", " ", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text.lower()


def _find_note(state: Dict[str, Any]) -> dict | None:
    for item in _rows(state, "vault_items"):
        if (
            item.get("kind") == "markdown"
            and _normalize_text(item.get("name")) == _normalize_text(TARGET_NOTE_NAME)
        ):
            return item
    return None


def eval_note_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    return 1.0 if _find_note(state) is not None else 0.0


def eval_note_parent_path(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    note = _find_note(state)
    if note is None:
        return 0.0
    return 1.0 if _normalize_text(note.get("parent_path")) == _normalize_text(TARGET_FOLDER) else 0.0


def eval_bookmark_group_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for bg in _rows(state, "bookmark_groups"):
        if _normalize_text(bg.get("name")) == _normalize_text(TARGET_GROUP_NAME):
            return 1.0
    return 0.0


def eval_daily_notes_template(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "daily_notes_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("template_file_location"))
        == _normalize_text(TARGET_TEMPLATE_PATH)
        else 0.0
    )


def eval_new_notes_folder(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "files_links_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("new_notes_folder"))
        == _normalize_text(TARGET_FOLDER)
        else 0.0
    )


def eval_property_deleted(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_PROPERTY_NAME):
            return 0.0
    return 1.0


def eval_base_view_limit(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == _normalize_text(TARGET_BASE_NAME)
            and item.get("kind") == "base"
        ):
            try:
                data = yaml.safe_load(item.get("content") or "") or {}
            except Exception:
                return 0.0
            for v in data.get("views", []) or []:
                if v.get("name") == TARGET_VIEW_NAME:
                    return 1.0 if v.get("limit") == TARGET_LIMIT else 0.0
            return 0.0
    return 0.0


def eval_hotkey_binding_removed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for ho in _rows(state, "hotkey_overrides"):
        if ho.get("command_id") == TARGET_COMMAND_ID:
            raw = ho.get("bindings_json")
            if raw is None:
                return 1.0
            try:
                bindings = json.loads(raw) if isinstance(raw, str) else raw
            except (json.JSONDecodeError, TypeError):
                return 0.0
            return 1.0 if isinstance(bindings, list) and len(bindings) == 0 else 0.0
    return 0.0


def grader_fn(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> Dict[str, Any]:
    return run_evaluation_criteria(
        model_response=model_response,
        current_state=current_state,
        eval_globals=globals(),
        **kwargs,
    )


__all__ = ["grader_fn"]

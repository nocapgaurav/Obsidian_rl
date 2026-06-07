from __future__ import annotations

import json
import re
from typing import Any, Dict

from grader.utils import run_evaluation_criteria

# --- Target Constants ---------------------------------------------------
TARGET_OLD_PROP_NAME = "tags"
TARGET_NEW_PROP_NAME = "keywords"
TARGET_ITEM_NAME = "Minimal Theme"
TARGET_PARENT_PATH = "References"
TARGET_BOOKMARK_ITEM_NAME = "Readme"
TARGET_NEW_NOTES_FOLDER = "Notes"
TARGET_TEMPLATES_FOLDER = "Templates"
TARGET_ZOOM_LEVEL = 90
TARGET_LINE_NUMBERS = True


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


def _find_vault_item_id(state: Dict[str, Any], name: str, vault_id: int = 1) -> Any:
    """Resolve a vault item's id by name and vault_id."""
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == _normalize_text(name)
            and item.get("vault_id") == vault_id
        ):
            return item.get("id")
    return None


def eval_property_renamed(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    new_found = False
    old_found = False
    for pt in _rows(state, "vault_property_types"):
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_NEW_PROP_NAME):
            new_found = True
        if _normalize_text(pt.get("name")) == _normalize_text(TARGET_OLD_PROP_NAME):
            old_found = True
    return 1.0 if new_found and not old_found else 0.0


def eval_vault_item_moved(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    for item in _rows(state, "vault_items"):
        if (
            _normalize_text(item.get("name")) == _normalize_text(TARGET_ITEM_NAME)
            and item.get("vault_id") == 1
        ):
            return (
                1.0
                if _normalize_text(item.get("parent_path"))
                == _normalize_text(TARGET_PARENT_PATH)
                else 0.0
            )
    return 0.0


def eval_file_bookmark_created(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    target_id = _find_vault_item_id(state, TARGET_BOOKMARK_ITEM_NAME, vault_id=1)
    if target_id is None:
        return 0.0
    for bm in _rows(state, "bookmarks"):
        if bm.get("vault_item_id") == target_id and bm.get("kind") == "file":
            return 1.0
    return 0.0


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
        == _normalize_text(TARGET_NEW_NOTES_FOLDER)
        else 0.0
    )


def eval_templates_folder(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "templates_settings")
    if not rows:
        return 0.0
    return (
        1.0
        if _normalize_text(rows[0].get("folder"))
        == _normalize_text(TARGET_TEMPLATES_FOLDER)
        else 0.0
    )


def eval_zoom_level(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "appearance_settings")
    if not rows:
        return 0.0
    try:
        return 1.0 if int(rows[0].get("zoom_level")) == TARGET_ZOOM_LEVEL else 0.0
    except (TypeError, ValueError):
        return 0.0


def eval_line_numbers(
    model_response: str, current_state: Dict[str, Any], **kwargs: Any
) -> float:
    state = _unwrap_state(current_state)
    rows = _rows(state, "editor_settings")
    if not rows:
        return 0.0
    return 1.0 if rows[0].get("line_numbers") == TARGET_LINE_NUMBERS else 0.0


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
